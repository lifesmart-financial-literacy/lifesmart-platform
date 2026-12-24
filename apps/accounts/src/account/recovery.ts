import type { AccessStore } from "../access";
import { normalizeEmail } from "../access";
import type { Auth } from "../auth";
import type { Row, Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import type { Env } from "../env";
import { mfaRequired, resetFactors, type AuthContext } from "../mfa";
import { recordEvent } from "./events";
import { hashLinkToken, newLinkToken } from "./tokens";

/**
 * Getting back in without the phone or the backup codes. Nothing happens straight away: the
 * person proves they hold the mailbox, everyone who might be the real owner is told, and only
 * after a day can the second step be removed. Staff whose role requires a second step still go
 * through an admin, because an inbox alone must never be enough to reach the staff area.
 */
export const COOLING_OFF_HOURS = 24;
const FINISH_DAYS = 7;

interface Deps {
  env: Env;
  sql: Sql;
  access: AccessStore;
  fetch: typeof fetch;
}

export async function recoveryContact(sql: Sql, userId: string) {
  const [row] = await sql.query(`SELECT * FROM recovery_contact WHERE user_id = $1`, [userId]);
  return row ? { email: String(row.email), verified: Boolean(row.verified_at) } : null;
}

export async function openRecovery(sql: Sql, userId: string) {
  const [row] = await sql.query(
    `SELECT * FROM recovery_request
     WHERE user_id = $1 AND status = 'waiting' AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  return row
    ? { id: String(row.id), readyAt: new Date(row.ready_at as string).toISOString() }
    : null;
}

const url = (env: Env, path: string, token: string) => {
  const u = new URL(path, env.ACCOUNTS_URL);
  u.searchParams.set("token", token);
  return u.toString();
};

/** Step one. Says nothing about whether the address has an account. */
export async function requestRecovery(deps: Deps & { auth: Auth }, email: string) {
  if (!emailEnabled(deps.env)) return;
  const ctx = await deps.auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(normalizeEmail(email));
  if (!found) return;
  const user = found.user as typeof found.user & { role?: string | null; banned?: boolean | null };
  if (user.banned) return;
  const contact = await recoveryContact(deps.sql, user.id);
  const to = contact?.verified ? contact.email : user.email;
  const effective = await deps.access.effectivePermissions(user.id, {
    email: user.email,
    legacyAdmin: user.role === "admin",
  });
  const mail = {
    to,
    template: "recovery" as const,
    subject: "Get back into your LifeSmart account",
    heading: "Get back into your account",
  };
  if (mfaRequired(effective)) {
    await sendAndLogMail(
      deps.env,
      {
        ...mail,
        body: "Your LifeSmart role needs two-step sign-in, so an owner or admin has to reset it for you. Contact them another way than email, so they know it is really you.",
        action: { label: "Open help", url: new URL("/help", deps.env.ACCOUNTS_URL).toString() },
      },
      deps.fetch,
      deps.access,
      { userId: user.id },
    );
    return;
  }
  const link = await newLinkToken();
  const cancel = await newLinkToken();
  await deps.sql.query(
    `INSERT INTO recovery_request (id, user_id, token_hash, cancel_hash, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '1 hour')`,
    [crypto.randomUUID(), user.id, link.hash, cancel.hash],
  );
  await sendAndLogMail(
    deps.env,
    {
      ...mail,
      body: `Use this if you have lost your phone, passkey or backup codes. Once you confirm, there is a ${COOLING_OFF_HOURS} hour wait, so the real owner has time to stop it. The link works for one hour.`,
      action: { label: "Start recovery", url: url(deps.env, "/recover/start", link.token) },
    },
    deps.fetch,
    deps.access,
    { userId: user.id },
  );
}

export async function findRecovery(
  sql: Sql,
  token: string,
  kind: "token" | "cancel" = "token",
): Promise<Row | null> {
  if (!token || token.length > 200) return null;
  const [row] = await sql.query(
    `SELECT r.*, u.email FROM recovery_request r JOIN "user" u ON u.id = r.user_id
     WHERE ${kind === "token" ? "token_hash" : "cancel_hash"} = $1 AND r.expires_at > now()
       AND r.status IN ('unconfirmed', 'waiting')`,
    [await hashLinkToken(token)],
  );
  return row ?? null;
}

/** Step two: they opened the email. Starts the wait and tells every address we have. */
export async function startRecovery(deps: Deps, token: string, headers: Headers) {
  const row = await findRecovery(deps.sql, token);
  if (!row) return null;
  if (row.status === "waiting") return { readyAt: new Date(row.ready_at as string) };
  // A fresh cancel link, because only its hash was kept.
  const cancel = await newLinkToken();
  const [started] = await deps.sql.query(
    `UPDATE recovery_request
     SET status = 'waiting', cancel_hash = $2, ready_at = now() + make_interval(hours => $3),
         expires_at = now() + make_interval(days => $4)
     WHERE id = $1 AND status = 'unconfirmed' RETURNING ready_at`,
    [row.id, cancel.hash, COOLING_OFF_HOURS, FINISH_DAYS],
  );
  if (!started) return null;
  const user = { id: String(row.user_id), email: String(row.email) };
  const contact = await recoveryContact(deps.sql, user.id);
  for (const to of new Set([user.email, ...(contact?.verified ? [contact.email] : [])])) {
    await sendAndLogMail(
      deps.env,
      {
        to,
        subject: "Someone is recovering your LifeSmart account",
        heading: "Account recovery has started",
        body: `In ${COOLING_OFF_HOURS} hours, two-step sign-in and passkeys can be removed from your account. If this is you, wait for that time to pass and open the same link again. If not, stop it now.`,
        action: { label: "Stop recovery", url: url(deps.env, "/recover/stop", cancel.token) },
        template: "recovery",
      },
      deps.fetch,
      deps.access,
      { userId: user.id },
    );
  }
  await deps.access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.recovery.started",
    target: user.id,
    detail: null,
  });
  await recordEvent(deps, user, "recovery_requested", { headers });
  return { readyAt: new Date(started.ready_at as string) };
}

async function close(deps: Deps, row: Row, headers: Headers) {
  const [closed] = await deps.sql.query(
    `UPDATE recovery_request SET status = 'cancelled'
     WHERE id = $1 AND status IN ('unconfirmed', 'waiting') RETURNING id`,
    [row.id],
  );
  if (!closed) return false;
  const user = { id: String(row.user_id), email: String(row.email) };
  await deps.access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.recovery.cancelled",
    target: user.id,
    detail: null,
  });
  await recordEvent(deps, user, "recovery_cancelled", { headers });
  return true;
}

export async function stopRecovery(deps: Deps, token: string, headers: Headers) {
  const row = await findRecovery(deps.sql, token, "cancel");
  return row ? close(deps, row, headers) : false;
}
export async function stopOwnRecovery(
  deps: Deps,
  user: { id: string; email: string },
  headers: Headers,
) {
  const open = await openRecovery(deps.sql, user.id);
  return open ? close(deps, { id: open.id, user_id: user.id, email: user.email }, headers) : false;
}

/** Step three, after the wait: remove the second step, sign out everywhere, set a password. */
export async function finishRecovery(deps: Deps & { auth: Auth }, token: string, headers: Headers) {
  const row = await findRecovery(deps.sql, token);
  if (!row || row.status !== "waiting") return null;
  const [done] = await deps.sql.query(
    `UPDATE recovery_request SET status = 'done'
     WHERE id = $1 AND status = 'waiting' AND ready_at <= now() RETURNING id`,
    [row.id],
  );
  if (!done) return null;
  const user = { id: String(row.user_id), email: String(row.email) };
  const removed = await resetFactors((await deps.auth.$context) as AuthContext, user.id);
  await deps.access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.recovery.finished",
    target: user.id,
    detail: { ...removed },
  });
  await recordEvent(deps, user, "recovery_finished", { headers });
  await deps.auth.api.requestPasswordReset({
    body: {
      email: user.email,
      redirectTo: new URL("/reset-password", deps.env.ACCOUNTS_URL).toString(),
    },
  });
  return { email: user.email };
}

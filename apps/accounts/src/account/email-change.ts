import type { AccessStore } from "../access";
import { normalizeEmail } from "../access";
import type { Auth } from "../auth";
import type { Row, Sql } from "../db";
import { sendAndLogMail } from "../email";
import type { Env } from "../env";
import { recordEvent } from "./events";
import { hashLinkToken, newLinkToken } from "./tokens";

/**
 * Changing the sign-in address. The new address must confirm it, and the old one is told at once
 * with a link that stops the change, or undoes it for a week afterwards. Someone who borrows a
 * signed-in browser therefore cannot quietly move the account.
 */
const CONFIRM_HOURS = 24;
const UNDO_DAYS = 7;

interface Deps {
  auth: Auth;
  env: Env;
  sql: Sql;
  access: AccessStore;
  fetch: typeof fetch;
}

export interface PendingEmailChange {
  id: string;
  newEmail: string;
  createdAt: string;
  expiresAt: string;
}

const link = (env: Env, path: string, token: string) => {
  const url = new URL(path, env.ACCOUNTS_URL);
  url.searchParams.set("token", token);
  return url.toString();
};

export async function pendingEmailChange(
  sql: Sql,
  userId: string,
): Promise<PendingEmailChange | null> {
  const [row] = await sql.query(
    `SELECT * FROM email_change WHERE user_id = $1 AND status = 'pending' AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  return row
    ? {
        id: String(row.id),
        newEmail: String(row.new_email),
        createdAt: new Date(row.created_at as string).toISOString(),
        expiresAt: new Date(row.expires_at as string).toISOString(),
      }
    : null;
}

const taken = async (auth: Auth, email: string) =>
  Boolean(await (await auth.$context).internalAdapter.findUserByEmail(email));

export async function startEmailChange(
  deps: Deps,
  user: { id: string; email: string },
  newEmail: string,
  headers: Headers,
) {
  const to = normalizeEmail(newEmail);
  const confirm = await newLinkToken();
  const cancel = await newLinkToken();
  await deps.sql.transaction([
    {
      text: `UPDATE email_change SET status = 'replaced' WHERE user_id = $1 AND status = 'pending'`,
      params: [user.id],
    },
    {
      text: `INSERT INTO email_change
               (id, user_id, old_email, new_email, confirm_hash, cancel_hash, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(hours => $7))`,
      params: [
        crypto.randomUUID(),
        user.id,
        user.email,
        to,
        confirm.hash,
        cancel.hash,
        CONFIRM_HOURS,
      ],
    },
  ]);
  // The screen says the same thing either way, so it cannot be used to find out who has an account.
  if (!(await taken(deps.auth, to))) {
    await sendAndLogMail(
      deps.env,
      {
        to,
        subject: "Confirm your new LifeSmart email",
        heading: "Confirm your new email",
        body: `Use this address to sign in to LifeSmart from now on. Until you confirm it, the old address keeps working. The link works for ${CONFIRM_HOURS} hours.`,
        action: { label: "Confirm email", url: link(deps.env, "/security/email", confirm.token) },
        template: "email_change",
      },
      deps.fetch,
      deps.access,
      { userId: user.id },
    );
  }
  await sendAndLogMail(
    deps.env,
    {
      to: user.email,
      subject: "Your LifeSmart email is about to change",
      heading: "Your email is about to change",
      body: `Someone signed in to your account asked to change its email to ${to}. If it was you, there is nothing to do. If not, stop it now: we will also sign out every device. You can still undo this for ${UNDO_DAYS} days after it happens.`,
      action: {
        label: "Stop this change",
        url: link(deps.env, "/security/email/stop", cancel.token),
      },
      template: "email_change",
    },
    deps.fetch,
    deps.access,
    { userId: user.id },
  );
  await recordEvent(deps, user, "email_change_requested", { headers, what: to });
}

export async function cancelOwnEmailChange(
  deps: Deps,
  user: { id: string; email: string },
  headers: Headers,
): Promise<boolean> {
  const [row] = await deps.sql.query(
    `UPDATE email_change SET status = 'cancelled' WHERE user_id = $1 AND status = 'pending'
     RETURNING new_email`,
    [user.id],
  );
  if (!row) return false;
  await recordEvent(deps, user, "email_change_cancelled", {
    headers,
    what: String(row.new_email),
  });
  return true;
}

export async function findEmailChange(
  sql: Sql,
  token: string,
  kind: "confirm" | "cancel",
): Promise<Row | null> {
  if (!token || token.length > 200) return null;
  const hash = await hashLinkToken(token);
  const [row] = await sql.query(
    kind === "confirm"
      ? `SELECT * FROM email_change
         WHERE confirm_hash = $1 AND status = 'pending' AND expires_at > now()`
      : `SELECT * FROM email_change WHERE cancel_hash = $1
         AND ((status = 'pending' AND expires_at > now())
           OR (status = 'done' AND completed_at > now() - make_interval(days => ${UNDO_DAYS})))`,
    [hash],
  );
  return row ?? null;
}

const setEmail = async (auth: Auth, userId: string, email: string) =>
  (await auth.$context).internalAdapter.updateUser(userId, { email, emailVerified: true });

export async function confirmEmailChange(deps: Deps, token: string, headers: Headers) {
  const row = await findEmailChange(deps.sql, token, "confirm");
  if (!row) return null;
  const to = String(row.new_email);
  if (await taken(deps.auth, to)) return null;
  const [claimed] = await deps.sql.query(
    `UPDATE email_change SET status = 'done', completed_at = now()
     WHERE id = $1 AND status = 'pending' RETURNING id`,
    [row.id],
  );
  if (!claimed) return null;
  const user = { id: String(row.user_id), email: String(row.old_email) };
  await setEmail(deps.auth, user.id, to);
  await deps.access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.email.changed",
    target: user.id,
    detail: { from: user.email, to },
  });
  await recordEvent(deps, user, "email_changed", { headers, what: to });
  return { email: to };
}

/** From the old address: stops a waiting change, or puts the address back, and locks out others. */
export async function stopEmailChange(deps: Deps, token: string, headers: Headers) {
  const row = await findEmailChange(deps.sql, token, "cancel");
  if (!row) return null;
  const user = { id: String(row.user_id), email: String(row.old_email) };
  const undone = row.status === "done";
  await deps.sql.query(`UPDATE email_change SET status = 'cancelled' WHERE id = $1`, [row.id]);
  const ctx = await deps.auth.$context;
  if (undone) await setEmail(deps.auth, user.id, user.email);
  await ctx.internalAdapter.deleteUserSessions(user.id);
  await deps.access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: undone ? "account.email.reverted" : "account.email.change_stopped",
    target: user.id,
    detail: { refused: row.new_email },
  });
  await recordEvent(deps, user, "email_change_cancelled", {
    headers,
    what: String(row.new_email),
  });
  await deps.auth.api
    .requestPasswordReset({
      body: {
        email: user.email,
        redirectTo: new URL("/reset-password", deps.env.ACCOUNTS_URL).toString(),
      },
    })
    .catch(() => undefined);
  return { undone, email: user.email };
}

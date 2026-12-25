import { recordEvent } from "../account/events";
import { hashLinkToken, newLinkToken } from "../account/tokens";
import type { Sql } from "../db";
import { revokeOidcTokensForUser } from "../disable-user";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import type { JobContext } from "../jobs";
import { errorFields, log } from "../observability";
import { endUserSessions } from "../sessions";
import { ukDate } from "../ui/format";
import { erasePerson, type EraseDeps, whyNotErase } from "./erase";

/** How long somebody has to change their mind. */
export const GRACE_DAYS = 7;

interface Person {
  id: string;
  email: string;
  role?: string | null;
}
export interface Pending {
  userId: string;
  deleteAfter: string;
}

const pending = (row: Record<string, unknown>): Pending => ({
  userId: String(row.user_id),
  deleteAfter: new Date(row.delete_after as string).toISOString(),
});
/** Too late once its time has come, unless something held it up. */
const CAN_UNDO = `(delete_after > now() OR held IS NOT NULL)`;

export async function findDeletion(sql: Sql, token: string) {
  if (!token) return null;
  const [row] = await sql.query(
    `SELECT * FROM account_deletion WHERE token_hash = $1 AND ${CAN_UNDO}`,
    [await hashLinkToken(token)],
  );
  return row ? pending(row) : null;
}

/** Signs them out everywhere and starts the wait. The caller has checked it is them. */
export async function askToDelete(deps: EraseDeps, person: Person, headers: Headers) {
  const no = await whyNotErase(deps.access, deps.sql, person);
  if (no) return no;
  const { token, hash } = await newLinkToken();
  // Asking twice keeps the first date, and the newest link is the one that works.
  const [row] = await deps.sql.query(
    `INSERT INTO account_deletion (user_id, token_hash, delete_after)
     VALUES ($1, $2, now() + make_interval(days => $3))
     ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash RETURNING *`,
    [person.id, hash, GRACE_DAYS],
  );
  const { deleteAfter } = pending(row!);
  await deps.access.audit({
    actorId: person.id,
    actorEmail: person.email,
    action: "account.delete_asked",
    target: person.id,
    detail: { deleteAfter },
  });
  await recordEvent(deps, person, "deletion_asked", { headers });
  if (emailEnabled(deps.env)) {
    const url = new URL("/privacy/keep", deps.env.ACCOUNTS_URL);
    url.searchParams.set("token", token);
    // Signing in is the other way to undo it, so a lost email does not stop anything.
    await sendAndLogMail(
      deps.env,
      wordedMail("account_deletion", {
        to: person.email,
        url: url.toString(),
        vars: { date: ukDate(deleteAfter) },
      }),
      deps.fetch,
      deps.access,
      { userId: person.id, via: "account_deletion" },
    ).catch((error) => log("error", "deletion_email_failed", errorFields(error)));
  }
  await endUserSessions(deps.auth, person.id);
  await revokeOidcTokensForUser(deps.auth, person.id);
  return { deleteAfter };
}

export async function keepAccount(
  deps: Omit<EraseDeps, "auth">,
  by: { token: string } | { userId: string; staff?: { id: string; email: string } },
  headers: Headers,
) {
  const [column, value] =
    "token" in by ? ["token_hash", await hashLinkToken(by.token)] : ["user_id", by.userId];
  const [row] = await deps.sql.query(
    `DELETE FROM account_deletion d USING "user" u
     WHERE u.id = d.user_id AND d.${column} = $1 AND ${CAN_UNDO} RETURNING u.id, u.email`,
    [value],
  );
  if (!row) return false;
  const person = { id: String(row.id), email: String(row.email) };
  const staff = "staff" in by ? by.staff : undefined;
  await deps.access.audit({
    actorId: staff?.id ?? person.id,
    actorEmail: staff?.email ?? person.email,
    action: "account.delete_stopped",
    target: person.id,
    detail: null,
  });
  await recordEvent(deps, person, "deletion_stopped", staff ? {} : { headers });
  return true;
}

/** Deletes the accounts whose week is up. */
export async function finishDeletions(ctx: JobContext) {
  // Held ones go last, so they never keep others waiting.
  const due = await ctx.sql.query(
    `SELECT u.id, u.email, u.role FROM account_deletion d JOIN "user" u ON u.id = d.user_id
     WHERE d.delete_after <= now()
     ORDER BY (d.held IS NOT NULL), d.delete_after LIMIT 25`,
  );
  let deleted = 0;
  let held = 0;
  const hold = (id: string, why: string) =>
    ctx.sql.query(`UPDATE account_deletion SET held = $2 WHERE user_id = $1`, [id, why]);
  for (const row of due) {
    const person = { id: String(row.id), email: String(row.email), role: row.role as string };
    try {
      const no = await whyNotErase(ctx.access, ctx.sql, person);
      if (no) {
        held += 1;
        await hold(person.id, no.message);
        continue;
      }
      // Takes away the chance to undo. No row means they just did.
      const mine = await ctx.sql.query(
        `UPDATE account_deletion SET held = NULL
         WHERE user_id = $1 AND delete_after <= now() RETURNING user_id`,
        [person.id],
      );
      if (!mine.length) continue;
      await erasePerson(ctx, person, {
        id: person.id,
        email: null,
        why: "They asked",
        action: "account.deleted",
      });
      deleted += 1;
    } catch (error) {
      held += 1;
      log("error", "delete_failed", { userId: person.id, ...errorFields(error) });
    }
  }
  return { deleted, held };
}

export interface DataRequests {
  waiting: {
    id: string;
    name: string;
    email: string;
    askedAt: string;
    deleteAfter: string;
    held: string | null;
  }[];
  done: { id: string; action: string; at: string; by: string | null }[];
}

/** What staff see: who asked to be deleted, and what has been done about people's data. */
export async function dataRequests(sql: Sql): Promise<DataRequests> {
  const [waiting, done] = await Promise.all([
    sql.query(
      `SELECT u.id, u.name, u.email, d.* FROM account_deletion d JOIN "user" u ON u.id = d.user_id
       ORDER BY d.delete_after LIMIT 200`,
    ),
    sql.query(
      `SELECT id, action, created_at, actor_email FROM audit_log
       WHERE action = ANY($1) ORDER BY created_at DESC LIMIT 50`,
      [Object.keys(DONE)],
    ),
  ]);
  return {
    waiting: waiting.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      email: String(row.email),
      askedAt: new Date(row.requested_at as string).toISOString(),
      deleteAfter: new Date(row.delete_after as string).toISOString(),
      held: (row.held as string | null) ?? null,
    })),
    done: done.map((row) => ({
      id: String(row.id),
      action: String(row.action),
      at: new Date(row.created_at as string).toISOString(),
      by: (row.actor_email as string | null) ?? null,
    })),
  };
}
const DONE = {
  "account.exported": 1,
  "user.data_exported": 1,
  "account.delete_asked": 1,
  "account.delete_stopped": 1,
  "account.deleted": 1,
  "account.erased": 1,
};

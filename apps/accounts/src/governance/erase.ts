import type { AccessStore } from "../access";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import { closeAccount, whyNotDisable } from "../disable-user";
import type { Env } from "../env";
import type { JobContext } from "../jobs";
import { errorFields, log } from "../observability";

export interface EraseDeps {
  auth: Auth;
  access: AccessStore;
  sql: Sql;
  env: Env;
  fetch: typeof fetch;
}
interface Person {
  id: string;
  email: string;
  role?: string | null;
}

/** Why this person cannot delete their own account yet, or null. */
export async function whyNotErase(access: AccessStore, sql: Sql, person: Person) {
  const staff = await whyNotDisable(access, person);
  if (staff) {
    return {
      code: staff.error,
      message: "LifeSmart needs this account. Make someone else an owner or admin first.",
    };
  }
  const [org] = await sql.query(
    `SELECT o.name FROM organisation_member m JOIN organisation o ON o.id = m.organisation_id
     WHERE m.user_id = $1 AND m.role = 'owner' AND o.status = 'active'
       AND EXISTS (SELECT 1 FROM organisation_member x
                   WHERE x.organisation_id = o.id AND x.user_id <> $1)
       AND NOT EXISTS (SELECT 1 FROM organisation_member x
                       WHERE x.organisation_id = o.id AND x.user_id <> $1 AND x.role = 'owner')
     LIMIT 1`,
    [person.id],
  );
  if (!org) return null;
  return {
    code: "LAST_ORG_OWNER",
    message: `You are the only owner of ${String(org.name)}. Make someone else an owner first.`,
  };
}

/**
 * Removes what deleting the account would leave behind, because it is known by address or by a
 * loose id. src/governance/data-map.ts lists every table, and a test looks for anything missed.
 */
async function eraseTraces(sql: Sql, { id, email }: Person) {
  const both = [id, email];
  await sql.transaction([
    {
      text: `DELETE FROM invite WHERE accepted_user_id = $1 OR lower(email) = lower($2)`,
      params: both,
    },
    {
      text: `DELETE FROM support_request WHERE user_id = $1 OR lower(email) = lower($2)`,
      params: both,
    },
    {
      text: `DELETE FROM sign_in_attempt WHERE user_id = $1 OR lower(email) = lower($2)`,
      params: both,
    },
    { text: `DELETE FROM email_log WHERE lower(to_email) = lower($1)`, params: [email] },
    { text: `DELETE FROM staff_note WHERE entity = 'user' AND entity_id = $1`, params: [id] },
    { text: `DELETE FROM entity_tag WHERE entity = 'user' AND entity_id = $1`, params: [id] },
    {
      text: `DELETE FROM verification
             WHERE strpos(value, $1) > 0 OR strpos(identifier, $1) > 0
                OR strpos(lower(value), lower($2)) > 0 OR strpos(lower(identifier), lower($2)) > 0`,
      params: both,
    },
    {
      text: `DELETE FROM sent_alert WHERE strpos(key, $1) > 0 OR strpos(lower(key), lower($2)) > 0`,
      params: both,
    },
    {
      text: `DELETE FROM directory_person
             WHERE NOT active AND (user_id = $1 OR lower(email) = lower($2))`,
      params: both,
    },
    {
      text: `UPDATE access_review_item SET user_id = 'deleted:' || gen_random_uuid(),
               name = 'Deleted account', email = '' WHERE user_id = $1`,
      params: [id],
    },
    {
      text: `UPDATE organisation_request SET created_by = 'Deleted account'
             WHERE lower(created_by) = lower($1)`,
      params: [email],
    },
  ]);
}

/**
 * Everything that has to happen before the row in "user" goes: every app is told, keys stop
 * working, and the traces are removed. If any of it fails the account is still there to try again.
 */
export async function prepareToErase(deps: EraseDeps, person: Person, by: string | null) {
  await closeAccount(deps, person, "Being deleted", by);
  await eraseTraces(deps.sql, person);
}

/** Deletes an account that belongs to somebody else. The caller has checked they may. */
export async function erasePerson(
  deps: EraseDeps,
  person: Person,
  by: { id: string | null; email: string | null; why: string; ip?: string | null; action?: string },
) {
  await prepareToErase(deps, person, by.email);
  const { internalAdapter } = await deps.auth.$context;
  await internalAdapter.deleteUser(person.id);
  await deps.access.audit({
    actorId: by.id,
    actorEmail: by.email,
    action: by.action ?? "account.erased",
    // Not the address: this row outlives the account.
    target: person.id,
    detail: { why: by.why },
    ip: by.ip ?? null,
  });
}

/** Deletes the accounts of people who left longer ago than the setting says. Off until it is set. */
export async function eraseLeavers(ctx: JobContext) {
  const due = await ctx.sql.query(
    `SELECT u.id, u.email, u.role FROM user_lifecycle l JOIN "user" u ON u.id = l.user_id
     JOIN log_settings s ON s.id = 'default'
     WHERE u.banned AND s.closed_account_days IS NOT NULL
       AND l.offboarded_at < now() - make_interval(days => s.closed_account_days)
     ORDER BY l.offboarded_at LIMIT 25`,
  );
  let erased = 0;
  for (const row of due) {
    const person = { id: String(row.id), email: String(row.email), role: row.role as string };
    try {
      await erasePerson(ctx, person, { id: null, email: null, why: "Left, and the time was up" });
      erased += 1;
    } catch (error) {
      log("error", "erase_failed", { userId: person.id, ...errorFields(error) });
    }
  }
  return { erased };
}

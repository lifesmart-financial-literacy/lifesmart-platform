import { mailOwners, once } from "../admin/reminders";
import type { JobContext } from "../jobs";
import { ukDate } from "../ui/format";

/** Emails owners 14 and 3 days before a key stops. A replaced key ends on purpose, so not those. */
export async function warnKeysEnding(ctx: Pick<JobContext, "sql" | "env" | "access" | "fetch">) {
  let sent = 0;
  const rows = await ctx.sql.query(
    `SELECT id, app, label, expires_at, expires_at <= now() + interval '3 days' AS soon
     FROM api_keys
     WHERE revoked_at IS NULL AND replaced_by IS NULL
       AND expires_at BETWEEN now() AND now() + interval '14 days'`,
  );
  for (const row of rows) {
    const ends = new Date(row.expires_at as string).toISOString();
    if (!(await once(ctx.sql, `key:${String(row.id)}:${ends}:${row.soon ? 3 : 14}`))) continue;
    await mailOwners(ctx, "key_ending", `/admin/keys/${String(row.id)}`, {
      key: String(row.label),
      app: String(row.app),
      date: ukDate(ends),
    });
    sent += 1;
  }
  return { sent };
}

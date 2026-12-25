import { once } from "../admin/reminders";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import type { JobContext } from "../jobs";

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** Mondays, to people who run an organisation and asked for it. Quiet weeks send nothing. */
export async function sendWeeklySummaries(
  { sql, env, access, fetch }: JobContext,
  now = new Date(),
) {
  if (!emailEnabled(env) || now.getUTCDay() !== 1) return { sent: 0 };
  const week = now.toISOString().slice(0, 10);
  const rows = await sql.query(
    `SELECT u.id AS user_id, u.email, o.id, o.name, o.slug,
       (SELECT count(*)::int FROM organisation_member x
        WHERE x.organisation_id = o.id AND x.created_at > $1::timestamptz - interval '7 days') AS joined,
       (SELECT count(*)::int FROM invite i WHERE i.organisation_id = o.id
          AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > $1) AS invited,
       (SELECT count(*)::int FROM access_request r
        WHERE r.organisation_id = o.id AND r.status = 'waiting') AS asked
     FROM "user" u JOIN organisation_member m ON m.user_id = u.id
     JOIN organisation o ON o.id = m.organisation_id
     WHERE u.notify_email_weekly AND NOT coalesce(u.banned, false) AND u.email_verified
       AND m.role IN ('owner', 'admin') AND o.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM account_deletion d WHERE d.user_id = u.id)`,
    [now.toISOString()],
  );
  let sent = 0;
  for (const row of rows) {
    const [joined, invited, asked] = [row.joined, row.invited, row.asked].map(Number) as [
      number,
      number,
      number,
    ];
    if (!joined && !invited && !asked) continue;
    if (!(await once(sql, `weekly:${String(row.user_id)}:${String(row.id)}:${week}`))) continue;
    await sendAndLogMail(
      env,
      wordedMail("weekly_summary", {
        to: String(row.email),
        url: new URL(`/org/${String(row.slug)}/people`, env.ACCOUNTS_URL).toString(),
        organisationId: String(row.id),
        vars: {
          organisation: String(row.name),
          joined: people(joined),
          invited: people(invited),
          asked: people(asked),
        },
      }),
      fetch,
      access,
      { organisationId: row.id, via: "weekly_summary" },
    );
    sent += 1;
  }
  return { sent };
}

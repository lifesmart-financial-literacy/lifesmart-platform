import type { JobContext } from "../jobs";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { ukDate } from "../ui/format";

const NOTICE_DAYS = [14, 3];
const OWNERS = `SELECT DISTINCT lower(u.email) AS email FROM "user" u JOIN user_role r ON r.user_id = u.id
  WHERE r.role_id = 'owner' AND NOT coalesce(u.banned, false)`;

/** True the first time this is asked for this key. */
async function once(sql: JobContext["sql"], key: string) {
  const rows = await sql.query(
    `INSERT INTO sent_alert (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key`,
    [key],
  );
  return rows.length > 0;
}

/** Tells an organisation's owners before a tool or trial ends, and LifeSmart's if it has none. */
export async function warnToolsEnding({ sql, env, access, fetch }: JobContext) {
  if (!emailEnabled(env)) return { sent: 0 };
  let sent = 0;
  for (const days of NOTICE_DAYS) {
    const due = await sql.query(
      `SELECT e.organisation_id, e.tool_id, e.ends_at, o.name FROM organisation_entitlement e
       JOIN organisation o ON o.id = e.organisation_id
       WHERE e.status IN ('active', 'trial') AND o.status = 'active' AND e.ends_at > now()
         AND e.ends_at <= now() + make_interval(days => $1)
         AND ($1 = 3 OR e.ends_at > now() + interval '3 days')`,
      [days],
    );
    for (const row of due) {
      const ends = new Date(row.ends_at as string).toISOString();
      // The date is in the key, so extending a trial starts the reminders again.
      if (
        !(await once(
          sql,
          `ending:${String(row.organisation_id)}:${String(row.tool_id)}:${ends}:${days}`,
        ))
      )
        continue;
      let to = await sql.query(
        `SELECT u.email FROM organisation_member m JOIN "user" u ON u.id = m.user_id
         WHERE m.organisation_id = $1 AND m.role = 'owner' AND NOT coalesce(u.banned, false)`,
        [row.organisation_id],
      );
      if (!to.length) to = await sql.query(OWNERS);
      for (const { email } of to) {
        await sendAndLogMail(
          env,
          wordedMail("tool_ending", {
            to: String(email),
            url: new URL("/help", env.ACCOUNTS_URL).toString(),
            organisationId: String(row.organisation_id),
            vars: {
              tool: TENANT_TOOLS.find((t) => t.id === row.tool_id)?.name ?? String(row.tool_id),
              organisation: String(row.name),
              date: ukDate(ends),
            },
          }),
          fetch,
          access,
          { organisationId: row.organisation_id, via: "tool_ending" },
        );
        sent += 1;
      }
    }
  }
  return { sent };
}

/** One in twenty not arriving, or one in a thousand reported, is when providers start to act. */
export const tooManyFailed = (sent: number, bounced: number, complained: number) =>
  sent >= 20 && (bounced / sent > 0.05 || complained / sent > 0.001);

export async function watchDelivery({ sql, env, access, fetch }: JobContext) {
  const [row] = await sql.query(
    `SELECT count(*)::int AS sent,
       count(*) FILTER (WHERE status IN ('bounced', 'failed'))::int AS bounced,
       count(*) FILTER (WHERE status = 'complained')::int AS complained
     FROM email_log WHERE sent_at > now() - interval '1 day' AND status <> 'suppressed'`,
  );
  const [sent, bounced, complained] = [row?.sent, row?.bounced, row?.complained].map(Number) as [
    number,
    number,
    number,
  ];
  const bad = tooManyFailed(sent, bounced, complained);
  if (
    bad &&
    emailEnabled(env) &&
    (await once(sql, `delivery:${new Date().toISOString().slice(0, 10)}`))
  ) {
    for (const { email } of await sql.query(OWNERS)) {
      await sendAndLogMail(
        env,
        wordedMail("delivery_alert", {
          to: String(email),
          url: new URL("/admin/emails", env.ACCOUNTS_URL).toString(),
          vars: { failed: String(bounced + complained), sent: String(sent) },
        }),
        fetch,
        access,
        { via: "delivery_alert" },
      );
    }
  }
  return { sent, bounced, complained, alerted: bad };
}

const STRONG = ["owner", "admin"];
const levelOf = (roles: string[]) => STRONG.find((r) => roles.includes(r)) ?? null;

/** Every owner hears when someone gains or loses owner or admin access. */
export async function tellOwners(
  deps: Pick<JobContext, "sql" | "env" | "access" | "fetch">,
  change: {
    person: { id: string; email: string; name?: string | null };
    actor: string;
    from: string[];
    to: string[];
  },
) {
  const [before, after] = [levelOf(change.from), levelOf(change.to)];
  if (before === after || !emailEnabled(deps.env)) return;
  const what = after ? `is now an ${after}` : `is no longer an ${before}`;
  for (const { email } of await deps.sql.query(OWNERS)) {
    await sendAndLogMail(
      deps.env,
      wordedMail("privilege_change", {
        to: String(email),
        url: new URL(
          `/admin/users/${change.person.id}?tab=access`,
          deps.env.ACCOUNTS_URL,
        ).toString(),
        vars: {
          person: change.person.name || change.person.email,
          change: what,
          actor: change.actor,
        },
      }),
      deps.fetch,
      deps.access,
      { userId: change.person.id, via: "privilege_change" },
    );
  }
}

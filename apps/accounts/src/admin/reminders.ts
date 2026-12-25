import type { JobContext } from "../jobs";
import { emailEnabled, sendAndLogMail } from "../email";
import type { WordingId } from "../email-wording";
import { wordedMail } from "../email-wording";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { ukDate } from "../ui/format";
import { orgContacts } from "../orgs/people";
import { seatCounts, seatState } from "../orgs/seats";

const NOTICE_DAYS = [14, 3];
const OWNERS = `SELECT DISTINCT lower(u.email) AS email FROM "user" u JOIN user_role r ON r.user_id = u.id
  WHERE r.role_id = 'owner' AND NOT coalesce(u.banned, false)`;

/** True the first time this is asked for this key. */
export async function once(sql: JobContext["sql"], key: string) {
  const rows = await sql.query(
    `INSERT INTO sent_alert (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key`,
    [key],
  );
  return rows.length > 0;
}

/** The same email to every LifeSmart owner. */
export async function mailOwners(
  { sql, env, access, fetch }: Pick<JobContext, "sql" | "env" | "access" | "fetch">,
  wording: WordingId,
  path: string,
  vars: Record<string, string>,
) {
  if (!emailEnabled(env)) return;
  for (const { email } of await sql.query(OWNERS)) {
    await sendAndLogMail(
      env,
      wordedMail(wording, {
        to: String(email),
        url: new URL(path, env.ACCOUNTS_URL).toString(),
        vars,
      }),
      fetch,
      access,
      { via: wording },
    );
  }
}

/** Tells an organisation's owners before a tool or trial ends, and LifeSmart's if it has none. */
export async function warnToolsEnding({ sql, env, access, fetch }: JobContext) {
  if (!emailEnabled(env)) return { sent: 0 };
  let sent = 0;
  for (const days of NOTICE_DAYS) {
    const due = await sql.query(
      `SELECT e.organisation_id, e.tool_id, e.ends_at, e.grace_days, o.name, o.slug FROM organisation_entitlement e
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
      const orgId = String(row.organisation_id);
      let to = await orgContacts(sql, orgId, ["owner"], true);
      let path = `/org/${String(row.slug)}/tools`;
      if (!to.length) {
        to = (await sql.query(OWNERS)).map((r) => String(r.email));
        path = `/admin/orgs/${orgId}?tab=tools`;
      }
      for (const email of to) {
        await sendAndLogMail(
          env,
          wordedMail("tool_ending", {
            to: email,
            url: new URL(path, env.ACCOUNTS_URL).toString(),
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

/** Tells an organisation's admins when a tool reaches 80% of its seats, and again when it is full. */
export async function warnSeats({ sql, env, access, fetch }: JobContext) {
  if (!emailEnabled(env)) return { sent: 0 };
  const orgs = await sql.query(
    `SELECT DISTINCT o.id, o.name, o.slug FROM organisation o
     JOIN organisation_entitlement e ON e.organisation_id = o.id
     WHERE o.status = 'active' AND e.status <> 'paused' AND e.seats > 0`,
  );
  const byId = new Map(orgs.map((o) => [String(o.id), o]));
  let sent = 0;
  for (const tool of await seatCounts(sql, [...byId.keys()])) {
    if (tool.status === "paused" || !tool.seats) continue;
    const key = (level: string) => `seats:${tool.organisationId}:${tool.toolId}:${level}`;
    const state = seatState(tool.used, tool.seats);
    if (state === "ok") {
      // Room again, so the next time it fills up is news.
      await sql.query(`DELETE FROM sent_alert WHERE key = ANY($1)`, [[key("low"), key("full")]]);
      continue;
    }
    const full = state !== "low";
    if (!(await once(sql, key(full ? "full" : "low")))) continue;
    const org = byId.get(tool.organisationId)!;
    for (const to of await orgContacts(sql, tool.organisationId, ["owner", "admin"])) {
      await sendAndLogMail(
        env,
        wordedMail("seats_low", {
          to,
          url: new URL(`/org/${String(org.slug)}/tools`, env.ACCOUNTS_URL).toString(),
          organisationId: tool.organisationId,
          vars: {
            organisation: String(org.name),
            used: String(tool.used),
            seats: String(tool.seats),
            tool: TENANT_TOOLS.find((t) => t.id === tool.toolId)?.name ?? tool.toolId,
            next: full
              ? "Nobody new can join until you have more seats or remove someone."
              : "Ask for more before you run out.",
          },
        }),
        fetch,
        access,
        { organisationId: tool.organisationId, via: "seats_low" },
      );
      sent += 1;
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
    await mailOwners({ sql, env, access, fetch }, "delivery_alert", "/admin/emails", {
      failed: String(bounced + complained),
      sent: String(sent),
    });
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
  await mailOwners(deps, "privilege_change", `/admin/users/${change.person.id}?tab=access`, {
    person: change.person.name || change.person.email,
    change: what,
    actor: change.actor,
  });
}

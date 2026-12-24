import type { Sql } from "../db";
import { csvCell } from "../log-query";
import type { AdminApp, AdminRouteCtx } from "./context";
import { csvFile } from "./context";

export const RANGES = [7, 30, 90] as const;
const n = (v: unknown) => Number(v ?? 0);

export async function insights(sql: Sql, days: number) {
  const since = `now() - make_interval(days => $1)`;
  const [daily, methods, reasons, [adoption], [invites], orgs, apps] = await Promise.all([
    // Session rows are removed when they end, so sign-ins are what shows who was active.
    sql.query(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day,
         count(DISTINCT a.user_id) FILTER (WHERE a.ok)::int AS people,
         count(a.id) FILTER (WHERE a.ok)::int AS sign_ins,
         count(a.id) FILTER (WHERE NOT a.ok)::int AS failed
       FROM generate_series(date_trunc('day', now()) - make_interval(days => $1 - 1),
                            date_trunc('day', now()), '1 day') d
       LEFT JOIN sign_in_attempt a ON a.at >= d AND a.at < d + interval '1 day'
       GROUP BY d ORDER BY d`,
      [days],
    ),
    sql.query(
      `SELECT method, count(*)::int AS n FROM sign_in_attempt
       WHERE ok AND at > ${since} GROUP BY method ORDER BY n DESC`,
      [days],
    ),
    sql.query(
      `SELECT reason, count(*)::int AS n FROM sign_in_attempt
       WHERE NOT ok AND at > ${since} GROUP BY reason ORDER BY n DESC LIMIT 6`,
      [days],
    ),
    sql.query(
      `SELECT count(*)::int AS people,
         count(*) FILTER (WHERE two_factor_enabled)::int AS authenticator,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM passkey p WHERE p.user_id = u.id))::int AS passkey,
         count(*) FILTER (WHERE two_factor_enabled
           OR EXISTS (SELECT 1 FROM passkey p WHERE p.user_id = u.id))::int AS either
       FROM "user" u WHERE NOT coalesce(banned, false)`,
    ),
    sql.query(
      `SELECT count(*)::int AS sent, count(accepted_at)::int AS accepted,
         count(*) FILTER (WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now())::int AS waiting,
         count(*) FILTER (WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= now())::int AS expired,
         count(revoked_at) FILTER (WHERE accepted_at IS NULL)::int AS revoked
       FROM invite WHERE created_at > ${since}`,
      [days],
    ),
    sql.query(
      `SELECT o.id, o.name, count(DISTINCT m.user_id)::int AS members,
         count(DISTINCT a.user_id)::int AS active, max(a.at) AS last_at
       FROM organisation o
       JOIN organisation_member m ON m.organisation_id = o.id
       LEFT JOIN sign_in_attempt a ON a.user_id = m.user_id AND a.ok AND a.at > ${since}
       GROUP BY o.id, o.name ORDER BY active DESC, members DESC, o.name LIMIT 20`,
      [days],
    ),
    sql.query(
      `SELECT params->>'client' AS client, count(*)::int AS n FROM analytics_event
       WHERE name = 'sso_authorize' AND params->>'outcome' = 'allow' AND created_at > ${since}
       GROUP BY 1 ORDER BY n DESC LIMIT 10`,
      [days],
    ),
  ]);
  return {
    days,
    daily: daily.map((r) => ({
      day: String(r.day),
      people: n(r.people),
      signIns: n(r.sign_ins),
      failed: n(r.failed),
    })),
    methods: methods.map((r) => ({ name: String(r.method), n: n(r.n) })),
    reasons: reasons.map((r) => ({ name: String(r.reason ?? "FAILED"), n: n(r.n) })),
    adoption: {
      people: n(adoption?.people),
      authenticator: n(adoption?.authenticator),
      passkey: n(adoption?.passkey),
      either: n(adoption?.either),
    },
    invites: {
      sent: n(invites?.sent),
      accepted: n(invites?.accepted),
      waiting: n(invites?.waiting),
      expired: n(invites?.expired),
      revoked: n(invites?.revoked),
    },
    organisations: orgs.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      members: n(r.members),
      active: n(r.active),
      lastAt: r.last_at ? new Date(r.last_at as string).toISOString() : null,
    })),
    apps: apps.map((r) => ({ name: String(r.client ?? "unknown"), n: n(r.n) })),
  };
}
export type Insights = Awaited<ReturnType<typeof insights>>;

export function registerInsightRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log } = ctx;
  const range = (value: string | undefined) => RANGES.find((d) => String(d) === value) ?? 30;

  app.get("/api/admin/insights", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
    return c.json(await insights(deps.sql(c.env), range(c.req.query("days"))));
  });

  app.post("/api/admin/insights/export", async (c) => {
    const g = await guard(c, true, "accounts.audit.view");
    if ("error" in g) return g.error;
    const days = range(c.req.query("days"));
    const data = await insights(deps.sql(c.env), days);
    const rows: unknown[][] = [
      ["Day", "People signed in", "Sign-ins", "Failed sign-ins"],
      ...data.daily.map((d) => [d.day, d.people, d.signIns, d.failed]),
      [],
      ["Organisation", "Members", "Signed in", "Last sign-in"],
      ...data.organisations.map((o) => [o.name, o.members, o.active, o.lastAt]),
      [],
      ["Sign-in method", "Sign-ins"],
      ...data.methods.map((m) => [m.name, m.n]),
    ];
    await log(c, g.access, g.user, "insights.exported", "insights", { days });
    return csvFile(
      c,
      `lifesmart-insights-${days}-days.csv`,
      rows.map((r) => r.map((v) => csvCell(v == null ? "" : String(v))).join(",")).join("\r\n"),
    );
  });
}

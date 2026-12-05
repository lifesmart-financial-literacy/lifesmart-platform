/**
 * Accounts Analytics API v1 - aggregates only, no personal data.
 * Spec: /cursor/stores/bot/specs/analytics-api-v1.md
 */
import { neon } from "@neondatabase/serverless";
import type { Context, Hono } from "hono";
import { APP_VERSION_TITLE } from "./app-version";
import type { Env } from "./env";
import { extractBearerOrApiKey, type KeyStore, verifyLocalAnalyticsKey } from "./keys";

export const ANALYTICS_APP_ID = "accounts";
export const ANALYTICS_VERSION = "1";

export const METRIC_CATALOGUE: { name: string; description: string }[] = [
  { name: "users_total", description: "Total LifeSmart accounts (all time)." },
  { name: "users_created", description: "Accounts created in the range." },
  { name: "sessions_created", description: "Sessions created in the range (login proxy)." },
  { name: "sso_access_tokens", description: "OIDC access tokens issued in the range." },
  { name: "oauth_clients", description: "Registered OIDC clients (current count)." },
  { name: "roles", description: "Role definitions (current count)." },
  { name: "users_with_admin_role", description: "Users currently holding the Admin role." },
  { name: "users_banned", description: "Currently disabled accounts." },
];

const LONDON = "Europe/London";

export type AnalyticsRange = { from: string; to: string };

export function defaultRange(now = new Date()): AnalyticsRange {
  const to = formatLondonDate(now);
  const fromDate = new Date(now.getTime() - 27 * 86400000);
  return { from: formatLondonDate(fromDate), to };
}

/** YYYY-MM-DD in Europe/London. */
export function formatLondonDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: LONDON,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function parseRange(
  from?: string | null,
  to?: string | null,
  now = new Date(),
): AnalyticsRange {
  const fallback = defaultRange(now);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  return {
    from: from && re.test(from) ? from : fallback.from,
    to: to && re.test(to) ? to : fallback.to,
  };
}

type Row = Record<string, unknown>;

export type AnalyticsMetrics = Record<string, number>;

export type AnalyticsQuery = {
  countUsersTotal(): Promise<number>;
  countUsersCreated(from: string, to: string): Promise<number>;
  countSessionsCreated(from: string, to: string): Promise<number>;
  countSsoAccessTokens(from: string, to: string): Promise<number>;
  countOauthClients(): Promise<number>;
  countRoles(): Promise<number>;
  countUsersWithAdminRole(): Promise<number>;
  countBannedUsers(): Promise<number>;
  ssoByClient(from: string, to: string): Promise<{ name: string; count: number }[]>;
  usersCreatedByDay(from: string, to: string): Promise<{ date: string; value: number }[]>;
  sessionsCreatedByDay(from: string, to: string): Promise<{ date: string; value: number }[]>;
};

export function neonAnalyticsQuery(env: Pick<Env, "DATABASE_URL">): AnalyticsQuery {
  const sql = neon(env.DATABASE_URL);
  const num = async (q: string, p: unknown[] = []) => {
    const rows = (await sql.query(q, p)) as Row[];
    return Number(rows[0]?.n ?? 0);
  };
  return {
    countUsersTotal: () => num(`SELECT COUNT(*)::int AS n FROM "user"`),
    countUsersCreated: (from, to) =>
      num(
        `SELECT COUNT(*)::int AS n FROM "user"
         WHERE (created_at AT TIME ZONE 'Europe/London')::date >= $1::date
           AND (created_at AT TIME ZONE 'Europe/London')::date <= $2::date`,
        [from, to],
      ),
    countSessionsCreated: (from, to) =>
      num(
        `SELECT COUNT(*)::int AS n FROM "session"
         WHERE (created_at AT TIME ZONE 'Europe/London')::date >= $1::date
           AND (created_at AT TIME ZONE 'Europe/London')::date <= $2::date`,
        [from, to],
      ),
    countSsoAccessTokens: (from, to) =>
      num(
        `SELECT COUNT(*)::int AS n FROM oauth_access_token
         WHERE created_at IS NOT NULL
           AND (created_at AT TIME ZONE 'Europe/London')::date >= $1::date
           AND (created_at AT TIME ZONE 'Europe/London')::date <= $2::date`,
        [from, to],
      ).catch(() => 0),
    countOauthClients: () =>
      num(
        `SELECT COUNT(*)::int AS n FROM oauth_client WHERE COALESCE(disabled, false) = false`,
      ).catch(() => 0),
    countRoles: () => num(`SELECT COUNT(*)::int AS n FROM role`).catch(() => 0),
    countUsersWithAdminRole: () =>
      num(`SELECT COUNT(*)::int AS n FROM user_role WHERE role_id = 'admin'`).catch(() => 0),
    countBannedUsers: () =>
      num(`SELECT COUNT(*)::int AS n FROM "user" WHERE COALESCE(banned, false) = true`),
    async ssoByClient(from, to) {
      try {
        const rows = (await sql.query(
          `SELECT client_id AS name, COUNT(*)::int AS count
           FROM oauth_access_token
           WHERE created_at IS NOT NULL
             AND (created_at AT TIME ZONE 'Europe/London')::date >= $1::date
             AND (created_at AT TIME ZONE 'Europe/London')::date <= $2::date
           GROUP BY client_id
           ORDER BY count DESC`,
          [from, to],
        )) as Row[];
        return rows.map((r) => ({ name: String(r.name), count: Number(r.count) }));
      } catch {
        return [];
      }
    },
    async usersCreatedByDay(from, to) {
      const rows = (await sql.query(
        `SELECT (created_at AT TIME ZONE 'Europe/London')::date::text AS date, COUNT(*)::int AS value
         FROM "user"
         WHERE (created_at AT TIME ZONE 'Europe/London')::date >= $1::date
           AND (created_at AT TIME ZONE 'Europe/London')::date <= $2::date
         GROUP BY 1 ORDER BY 1`,
        [from, to],
      )) as Row[];
      return rows.map((r) => ({ date: String(r.date), value: Number(r.value) }));
    },
    async sessionsCreatedByDay(from, to) {
      const rows = (await sql.query(
        `SELECT (created_at AT TIME ZONE 'Europe/London')::date::text AS date, COUNT(*)::int AS value
         FROM "session"
         WHERE (created_at AT TIME ZONE 'Europe/London')::date >= $1::date
           AND (created_at AT TIME ZONE 'Europe/London')::date <= $2::date
         GROUP BY 1 ORDER BY 1`,
        [from, to],
      )) as Row[];
      return rows.map((r) => ({ date: String(r.date), value: Number(r.value) }));
    },
  };
}

/** In-memory analytics for tests. */
export function memoryAnalyticsQuery(seed?: {
  users?: { id: string; createdAt: Date; banned?: boolean }[];
  sessions?: { createdAt: Date }[];
  sso?: { clientId: string; createdAt: Date }[];
  roles?: number;
  adminUsers?: number;
  oauthClients?: number;
}): AnalyticsQuery {
  const users = seed?.users ?? [];
  const sessions = seed?.sessions ?? [];
  const sso = seed?.sso ?? [];
  const inRange = (d: Date, from: string, to: string) => {
    const day = formatLondonDate(d);
    return day >= from && day <= to;
  };
  return {
    async countUsersTotal() {
      return users.length;
    },
    async countUsersCreated(from, to) {
      return users.filter((u) => inRange(u.createdAt, from, to)).length;
    },
    async countSessionsCreated(from, to) {
      return sessions.filter((s) => inRange(s.createdAt, from, to)).length;
    },
    async countSsoAccessTokens(from, to) {
      return sso.filter((t) => inRange(t.createdAt, from, to)).length;
    },
    async countOauthClients() {
      return seed?.oauthClients ?? 0;
    },
    async countRoles() {
      return seed?.roles ?? 0;
    },
    async countUsersWithAdminRole() {
      return seed?.adminUsers ?? 0;
    },
    async countBannedUsers() {
      return users.filter((u) => u.banned).length;
    },
    async ssoByClient(from, to) {
      const map = new Map<string, number>();
      for (const t of sso.filter((x) => inRange(x.createdAt, from, to))) {
        map.set(t.clientId, (map.get(t.clientId) ?? 0) + 1);
      }
      return [...map].map(([name, count]) => ({ name, count }));
    },
    async usersCreatedByDay(from, to) {
      const map = new Map<string, number>();
      for (const u of users.filter((x) => inRange(x.createdAt, from, to))) {
        const d = formatLondonDate(u.createdAt);
        map.set(d, (map.get(d) ?? 0) + 1);
      }
      return [...map]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, value]) => ({ date, value }));
    },
    async sessionsCreatedByDay(from, to) {
      const map = new Map<string, number>();
      for (const s of sessions.filter((x) => inRange(x.createdAt, from, to))) {
        const d = formatLondonDate(s.createdAt);
        map.set(d, (map.get(d) ?? 0) + 1);
      }
      return [...map]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, value]) => ({ date, value }));
    },
  };
}

export async function buildSummaryMetrics(
  q: AnalyticsQuery,
  range: AnalyticsRange,
): Promise<AnalyticsMetrics> {
  const [
    users_total,
    users_created,
    sessions_created,
    sso_access_tokens,
    oauth_clients,
    roles,
    users_with_admin_role,
    users_banned,
  ] = await Promise.all([
    q.countUsersTotal(),
    q.countUsersCreated(range.from, range.to),
    q.countSessionsCreated(range.from, range.to),
    q.countSsoAccessTokens(range.from, range.to),
    q.countOauthClients(),
    q.countRoles(),
    q.countUsersWithAdminRole(),
    q.countBannedUsers(),
  ]);
  return {
    users_total,
    users_created,
    sessions_created,
    sso_access_tokens,
    oauth_clients,
    roles,
    users_with_admin_role,
    users_banned,
  };
}

const ANALYTICS_ORIGINS = new Set([
  "https://analytics.lifesmartfinance.com",
  "https://analytics-staging.lifesmartfinance.com",
]);

async function analyticsCors(c: Context<{ Bindings: Env }>, next: () => Promise<void>) {
  const origin = c.req.header("origin");
  if (origin && ANALYTICS_ORIGINS.has(origin)) {
    c.header("access-control-allow-origin", origin);
    c.header("vary", "Origin");
    c.header("access-control-allow-methods", "GET, OPTIONS");
    c.header("access-control-allow-headers", "authorization, content-type, x-api-key");
    c.header("access-control-max-age", "600");
  }
  if (c.req.method === "OPTIONS") {
    return c.body(null, 204);
  }
  await next();
}

export type AnalyticsApiDeps = {
  query: (env: Env) => AnalyticsQuery;
  /** Optional: also accept registry keys with analytics:read (in addition to local secret). */
  keys?: (env: Env) => KeyStore;
};

async function requireAnalyticsAuth(c: Context<{ Bindings: Env }>, _deps: AnalyticsApiDeps) {
  const local = verifyLocalAnalyticsKey(
    extractBearerOrApiKey(c.req.raw.headers),
    c.env.ANALYTICS_API_KEY,
  );
  if (local === "ok") return { ok: true as const };
  if (local === "disabled") {
    // Fail closed when no local secret - do not fall through to registry unless explicitly enabled.
    return { ok: false as const, status: 503 as const, body: { error: "analytics_api_disabled" } };
  }
  return { ok: false as const, status: 401 as const, body: { error: "unauthorized" } };
}

export function registerAnalyticsApi(
  app: Hono<{ Bindings: Env }>,
  deps: AnalyticsApiDeps = { query: neonAnalyticsQuery },
) {
  app.use("/api/analytics/v1/*", analyticsCors);

  app.get("/api/analytics/v1/health", (c) =>
    c.json({
      app: ANALYTICS_APP_ID,
      version: ANALYTICS_VERSION,
      ok: true,
      time: new Date().toISOString(),
      build: APP_VERSION_TITLE,
    }),
  );

  app.get("/api/analytics/v1/metrics", async (c) => {
    const auth = await requireAnalyticsAuth(c, deps);
    if (!auth.ok) return c.json(auth.body, auth.status);
    return c.json({ app: ANALYTICS_APP_ID, version: ANALYTICS_VERSION, metrics: METRIC_CATALOGUE });
  });

  app.get("/api/analytics/v1/summary", async (c) => {
    const auth = await requireAnalyticsAuth(c, deps);
    if (!auth.ok) return c.json(auth.body, auth.status);
    const range = parseRange(c.req.query("from"), c.req.query("to"));
    const metrics = await buildSummaryMetrics(deps.query(c.env), range);
    return c.json({
      app: ANALYTICS_APP_ID,
      version: ANALYTICS_VERSION,
      range,
      generatedAt: new Date().toISOString(),
      metrics,
      sources: ["neon:lifesmart-accounts"],
    });
  });

  app.get("/api/analytics/v1/timeseries", async (c) => {
    const auth = await requireAnalyticsAuth(c, deps);
    if (!auth.ok) return c.json(auth.body, auth.status);
    const metric = c.req.query("metric") || "users_created";
    const range = parseRange(c.req.query("from"), c.req.query("to"));
    const interval = c.req.query("interval") === "week" ? "week" : "day";
    const q = deps.query(c.env);
    let points: { date: string; value: number }[] = [];
    if (metric === "sessions_created") points = await q.sessionsCreatedByDay(range.from, range.to);
    else if (metric === "users_created") points = await q.usersCreatedByDay(range.from, range.to);
    else {
      return c.json({ error: "unknown_metric", message: `No timeseries for "${metric}".` }, 400);
    }
    if (interval === "week") {
      // Collapse to ISO week start (Monday) sums - still aggregates only.
      const map = new Map<string, number>();
      for (const p of points) {
        const d = new Date(`${p.date}T12:00:00Z`);
        const day = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() - (day - 1));
        const key = d.toISOString().slice(0, 10);
        map.set(key, (map.get(key) ?? 0) + p.value);
      }
      points = [...map]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, value]) => ({ date, value }));
    }
    return c.json({
      app: ANALYTICS_APP_ID,
      metric,
      interval,
      points,
    });
  });

  app.get("/api/analytics/v1/events", async (c) => {
    const auth = await requireAnalyticsAuth(c, deps);
    if (!auth.ok) return c.json(auth.body, auth.status);
    const range = parseRange(c.req.query("from"), c.req.query("to"));
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50)));
    const events = (await deps.query(c.env).ssoByClient(range.from, range.to))
      .slice(0, limit)
      .map((e) => ({ name: `sso_signin:${e.name}`, count: e.count }));
    return c.json({
      app: ANALYTICS_APP_ID,
      version: ANALYTICS_VERSION,
      range,
      events,
    });
  });
}

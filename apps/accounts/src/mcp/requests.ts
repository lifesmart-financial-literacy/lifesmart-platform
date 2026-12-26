/** Every request a developer token makes, and the numbers shown on its page. */
import type { Sql } from "../db";

export const REQUEST_DAYS = [7, 14, 30] as const;
export const REQUESTS_PER_PAGE = 25;

export type RequestOutcome = "ok" | "error" | "denied" | "rate_limit";

export interface RequestInput {
  tokenId: string;
  protocol: "mcp" | "http";
  method: string;
  endpoint: string | null;
  status: number;
  outcome: RequestOutcome;
  error?: string | null;
  durationMs: number;
  ip?: string | null;
  userAgent?: string | null;
}

export interface RequestRow {
  id: string;
  at: string;
  protocol: "mcp" | "http";
  method: string;
  endpoint: string | null;
  status: number;
  outcome: RequestOutcome;
  error: string | null;
  durationMs: number;
  ip: string | null;
}

export interface TokenAnalytics {
  days: number;
  page: number;
  pages: number;
  summary: {
    requests: number;
    ok: number;
    errors: number;
    denied: number;
    rateLimited: number;
    averageMs: number;
    sources: number;
  };
  daily: { day: string; total: number; ok: number; failed: number }[];
  endpoints: { name: string; value: number }[];
  methods: { name: string; value: number }[];
  outcomes: { name: Exclude<RequestOutcome, "ok">; value: number }[];
  requests: RequestRow[];
}

const n = (value: unknown) => Number(value ?? 0);
const iso = (value: unknown) => new Date(value as string).toISOString();

export async function recordRequest(sql: Sql, input: RequestInput): Promise<void> {
  await sql.query(
    `INSERT INTO mcp_request
       (token_id, protocol, method, endpoint, status, outcome, error, duration_ms, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      input.tokenId,
      input.protocol,
      input.method.slice(0, 120),
      input.endpoint?.slice(0, 200) ?? null,
      input.status,
      input.outcome,
      input.error?.slice(0, 300) ?? null,
      Math.max(0, Math.round(input.durationMs)),
      input.ip?.slice(0, 80) ?? null,
      input.userAgent?.slice(0, 200) ?? null,
    ],
  );
}

export function requestDays(value: string | null | undefined): number {
  const found = REQUEST_DAYS.find((days) => String(days) === value);
  return found ?? 30;
}

export function requestPage(value: string | null | undefined): number {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

/** Summaries for one token in one period, and a page of the requests behind them. */
export async function tokenAnalytics(
  sql: Sql,
  tokenId: string,
  opts: { days: number; page?: number },
): Promise<TokenAnalytics> {
  const days = opts.days;
  const pageSize = REQUESTS_PER_PAGE;
  const since = `now() - make_interval(days => $2)`;
  const [daily, [summary], endpoints, methods, [count]] = await Promise.all([
    sql.query(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day,
         count(r.id)::int AS total,
         count(r.id) FILTER (WHERE r.outcome = 'ok')::int AS ok,
         count(r.id) FILTER (WHERE r.outcome <> 'ok')::int AS failed
       FROM generate_series(date_trunc('day', now()) - make_interval(days => $2 - 1),
                            date_trunc('day', now()), '1 day') d
       LEFT JOIN mcp_request r ON r.token_id = $1
         AND r.at >= d AND r.at < d + interval '1 day'
       GROUP BY d ORDER BY d`,
      [tokenId, days],
    ),
    sql.query(
      `SELECT count(*)::int AS requests,
         count(*) FILTER (WHERE outcome = 'ok')::int AS ok,
         count(*) FILTER (WHERE outcome = 'error')::int AS errors,
         count(*) FILTER (WHERE outcome = 'denied')::int AS denied,
         count(*) FILTER (WHERE outcome = 'rate_limit')::int AS rate_limited,
         coalesce(round(avg(duration_ms))::int, 0) AS average_ms,
         count(DISTINCT ip)::int AS sources
       FROM mcp_request WHERE token_id = $1 AND at > ${since}`,
      [tokenId, days],
    ),
    sql.query(
      `SELECT coalesce(nullif(endpoint, ''), method) AS name, count(*)::int AS value
       FROM mcp_request WHERE token_id = $1 AND at > ${since}
       GROUP BY 1 ORDER BY value DESC, name LIMIT 8`,
      [tokenId, days],
    ),
    sql.query(
      `SELECT protocol || ' ' || method AS name, count(*)::int AS value
       FROM mcp_request WHERE token_id = $1 AND at > ${since}
       GROUP BY 1 ORDER BY value DESC, name LIMIT 8`,
      [tokenId, days],
    ),
    sql.query(
      `SELECT count(*)::int AS total FROM mcp_request WHERE token_id = $1 AND at > ${since}`,
      [tokenId, days],
    ),
  ]);
  const total = n(count?.total);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, opts.page ?? 1), pages);
  const rows = await sql.query(
    `SELECT id::text, at, protocol, method, endpoint, status, outcome, error, duration_ms, ip
     FROM mcp_request WHERE token_id = $1 AND at > now() - make_interval(days => $2)
     ORDER BY at DESC, id DESC LIMIT $3 OFFSET $4`,
    [tokenId, days, pageSize, (page - 1) * pageSize],
  );
  const summaryRow = summary as Record<string, unknown>;
  return {
    days,
    page,
    pages,
    summary: {
      requests: n(summaryRow?.requests),
      ok: n(summaryRow?.ok),
      errors: n(summaryRow?.errors),
      denied: n(summaryRow?.denied),
      rateLimited: n(summaryRow?.rate_limited),
      averageMs: n(summaryRow?.average_ms),
      sources: n(summaryRow?.sources),
    },
    daily: daily.map((row) => ({
      day: String(row.day),
      total: n(row.total),
      ok: n(row.ok),
      failed: n(row.failed),
    })),
    endpoints: endpoints.map((row) => ({ name: String(row.name), value: n(row.value) })),
    methods: methods.map((row) => ({ name: String(row.name), value: n(row.value) })),
    outcomes: [
      { name: "error" as const, value: n(summaryRow?.errors) },
      { name: "denied" as const, value: n(summaryRow?.denied) },
      { name: "rate_limit" as const, value: n(summaryRow?.rate_limited) },
    ].filter((row) => row.value > 0),
    requests: rows.map((row) => ({
      id: String(row.id),
      at: iso(row.at),
      protocol: row.protocol === "mcp" ? "mcp" : "http",
      method: String(row.method),
      endpoint: row.endpoint ? String(row.endpoint) : null,
      status: n(row.status),
      outcome: row.outcome as RequestOutcome,
      error: row.error ? String(row.error) : null,
      durationMs: n(row.duration_ms),
      ip: row.ip ? String(row.ip) : null,
    })),
  };
}

/** Every request for one token in the period, for a CSV download. */
export async function exportRequests(sql: Sql, tokenId: string, days: number) {
  const rows = await sql.query(
    `SELECT at, protocol, method, endpoint, status, outcome, error, duration_ms, ip, user_agent
     FROM mcp_request WHERE token_id = $1 AND at > now() - make_interval(days => $2)
     ORDER BY at DESC, id DESC LIMIT 5000`,
    [tokenId, days],
  );
  return rows.map((row) => ({
    at: iso(row.at),
    protocol: String(row.protocol),
    method: String(row.method),
    endpoint: row.endpoint ? String(row.endpoint) : "",
    status: n(row.status),
    outcome: String(row.outcome),
    error: row.error ? String(row.error) : "",
    durationMs: n(row.duration_ms),
    ip: row.ip ? String(row.ip) : "",
    userAgent: row.user_agent ? String(row.user_agent) : "",
  }));
}

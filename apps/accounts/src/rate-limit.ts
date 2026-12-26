import type { Sql } from "./db";
import type { Env } from "./env";
import { errorFields, log } from "./observability";

/**
 * Durable, shared counters. Better Auth's limiter is per-isolate memory, so it resets whenever
 * Cloudflare starts a new isolate. These survive that and are the same for every location.
 *
 * Keys are hashed before they are stored: the table never holds an IP address or an email.
 */
export interface RateLimit {
  scope: string;
  max: number;
  windowSec: number;
}

export interface RateResult {
  ok: boolean;
  count: number;
  retryAfterSec: number;
}

export const RATE_LIMITS = {
  inviteRequestIp: { scope: "invite-request:ip", max: 5, windowSec: 3600 },
  inviteRequestEmail: { scope: "invite-request:email", max: 3, windowSec: 86_400 },
  /** All invite requests together: beyond this they are still audited, but admins get no mail. */
  inviteRequestMail: { scope: "invite-request:mail", max: 20, windowSec: 3600 },
  /** A whole hall can share one address. The link's own limit is what holds numbers down. */
  inviteLinkIp: { scope: "invite-link:ip", max: 300, windowSec: 3600 },
  inviteLinkEmail: { scope: "invite-link:email", max: 3, windowSec: 3600 },
  passwordResetIp: { scope: "password-reset:ip", max: 10, windowSec: 3600 },
  passwordResetEmail: { scope: "password-reset:email", max: 5, windowSec: 3600 },
  /** A class can share one address, so this only stops someone working through a list. */
  signInCodeIp: { scope: "sign-in-code:ip", max: 200, windowSec: 3600 },
  signInCodeEmail: { scope: "sign-in-code:email", max: 6, windowSec: 3600 },
  stepUpUser: { scope: "step-up:user", max: 15, windowSec: 900 },
  securityCodeUser: { scope: "security-code:user", max: 5, windowSec: 900 },
  emailChangeUser: { scope: "email-change:user", max: 5, windowSec: 3600 },
  recoveryIp: { scope: "recovery:ip", max: 10, windowSec: 3600 },
  recoveryEmail: { scope: "recovery:email", max: 3, windowSec: 3600 },
  supportUser: { scope: "support:user", max: 5, windowSec: 3600 },
  // Mail services send these for many people from one address.
  unsubscribeIp: { scope: "unsubscribe:ip", max: 600, windowSec: 3600 },
  exportUser: { scope: "export:user", max: 5, windowSec: 3600 },
  /** Each MCP token: a steady pace, and a short burst within it. */
  mcpToken: { scope: "mcp:token", max: 120, windowSec: 60 },
  mcpBurst: { scope: "mcp:burst", max: 30, windowSec: 5 },
  /** Refused MCP calls that are written to the audit log. The rest are only counted. */
  mcpDenied: { scope: "mcp:denied", max: 20, windowSec: 3600 },
  accessRequestUser: { scope: "access-request:user", max: 10, windowSec: 3600 },
} as const satisfies Record<string, RateLimit>;

export async function hashKey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Counts one hit. Fails open: a database problem must not lock everyone out. */
export async function hitRateLimit(
  sql: Sql,
  limit: RateLimit,
  key: string,
  now = Date.now(),
): Promise<RateResult> {
  const windowMs = limit.windowSec * 1000;
  const start = Math.floor(now / windowMs) * windowMs;
  const retryAfterSec = Math.max(1, Math.ceil((start + windowMs - now) / 1000));
  try {
    const rows = await sql.query(
      `INSERT INTO rate_counter (scope, key_hash, window_start, expires_at, max)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (scope, key_hash, window_start)
         DO UPDATE SET count = rate_counter.count + 1, max = EXCLUDED.max
       RETURNING count`,
      [
        limit.scope,
        await hashKey(key.trim().toLowerCase()),
        new Date(start).toISOString(),
        new Date(start + windowMs).toISOString(),
        limit.max,
      ],
    );
    const count = Number(rows[0]?.count ?? 0);
    return { ok: count <= limit.max, count, retryAfterSec };
  } catch (error) {
    log("warn", "rate_limit.unavailable", { scope: limit.scope, ...errorFields(error) });
    return { ok: true, count: 0, retryAfterSec };
  }
}

/** Requests turned away per scope since `sinceHours` ago, for the staff system page. */
export async function rateLimitSummary(sql: Sql, sinceHours = 24) {
  const rows = await sql.query(
    `SELECT scope, sum(count)::int AS requests,
            sum(greatest(count - max, 0))::int AS blocked,
            count(*) FILTER (WHERE count > max)::int AS sources
     FROM rate_counter WHERE window_start > now() - make_interval(hours => $1)
     GROUP BY scope ORDER BY blocked DESC, scope`,
    [sinceHours],
  );
  return rows.map((r) => ({
    scope: String(r.scope),
    requests: Number(r.requests),
    blocked: Number(r.blocked),
    sources: Number(r.sources),
  }));
}

export function clientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip")?.trim() || "unknown";
}

/**
 * First line of defence at the edge, before any database work. Uses the Workers rate limiting
 * binding, which is per Cloudflare location. Absent locally and in tests, where it allows.
 */
export async function edgeAllows(env: Env, headers: Headers, bucket: string): Promise<boolean> {
  if (!env.EDGE_LIMITER) return true;
  try {
    return (await env.EDGE_LIMITER.limit({ key: `${bucket}:${clientIp(headers)}` })).success;
  } catch {
    return true;
  }
}

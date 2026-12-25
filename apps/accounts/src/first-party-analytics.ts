/**
 * First-party product analytics for accounts (Neon). Closed event set, no personal data.
 * Schemas mirror packages/analytics EVENT_SCHEMAS for the events accounts records.
 */
import { EMAIL_CODE_PATH } from "./sign-in-ways";
import { errorFields, log } from "./observability";
import { connect } from "./db";
import type { Env } from "./env";

/** Events accounts records server-side / via POST /api/analytics. */
export const FIRST_PARTY_EVENTS = [
  "login",
  "sign_up",
  "sso_authorize",
  "permission_denied",
  "page_view",
  "feature_used",
] as const;

export type FirstPartyEventName = (typeof FIRST_PARTY_EVENTS)[number];

export type FirstPartyRecord = {
  name: FirstPartyEventName;
  params: Record<string, string | number>;
  path?: string;
};

export interface AnalyticsStore {
  record(event: FirstPartyRecord): Promise<void>;
  /** Recent rows for tests / staff tooling. Newest first. */
  list(limit?: number): Promise<(FirstPartyRecord & { id: string; createdAt: Date })[]>;
  countByName(since?: Date): Promise<Record<string, number>>;
}

const ALLOWED = new Set<string>(FIRST_PARTY_EVENTS);
const ID_RE = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GA4_ID_RE = /^G-[A-Z0-9]{6,14}$/;

const SCHEMAS: Record<
  FirstPartyEventName,
  Record<string, { kind: string; values?: readonly string[]; optional?: boolean }>
> = {
  login: { method: { kind: "enum", values: ["password", "google", "code", "sso"] } },
  sign_up: { method: { kind: "enum", values: ["password", "google", "code", "sso"] } },
  sso_authorize: {
    client: { kind: "id" },
    outcome: { kind: "enum", values: ["allow", "deny"] },
  },
  permission_denied: { resource: { kind: "id" } },
  page_view: { path: { kind: "path", optional: true } },
  feature_used: { feature: { kind: "id" }, action: { kind: "id", optional: true } },
};

function newId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

function looksLikeIdentifier(value: string): boolean {
  return (
    value.includes("@") ||
    UUID_RE.test(value) ||
    /^[0-9a-f]{16,}$/i.test(value) ||
    /^\d{5,}$/.test(value) ||
    /\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(value)
  );
}

/** Same redaction rules as packages/analytics sanitizePath. */
export function sanitizePath(input: string): string {
  let p = String(input ?? "");
  p = p.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "");
  p = p.split("#")[0]!.split("?")[0]!;
  if (!p.startsWith("/")) p = `/${p}`;
  const segments = p.split("/").map((segment) => {
    if (!segment) return segment;
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      /* keep raw */
    }
    if (
      looksLikeIdentifier(decoded) ||
      decoded.length > 40 ||
      (/^[A-Z0-9]{5,8}$/.test(decoded) && /\d/.test(decoded) && /[A-Z]/.test(decoded))
    ) {
      return ":id";
    }
    return segment;
  });
  const out = segments.join("/").replace(/\/{2,}/g, "/");
  return out.length > 1 ? out.replace(/\/$/, "") : out;
}

/** Treat missing, "undefined", "null" and example IDs as not configured. */
export function normalizeGa4Id(value: string | undefined | null): string | undefined {
  const v = (value ?? "").trim();
  return GA4_ID_RE.test(v) && !/^G-X+$/.test(v) ? v : undefined;
}

function validateParam(
  spec: { kind: string; values?: readonly string[]; optional?: boolean },
  value: unknown,
): string | number | undefined {
  if (spec.kind === "enum") {
    return typeof value === "string" && spec.values?.includes(value) ? value : undefined;
  }
  if (spec.kind === "id") {
    return typeof value === "string" &&
      value.length <= 48 &&
      ID_RE.test(value) &&
      !looksLikeIdentifier(value)
      ? value
      : undefined;
  }
  if (spec.kind === "path") {
    return typeof value === "string" ? sanitizePath(value).slice(0, 100) : undefined;
  }
  return undefined;
}

/** Validate and normalise a first-party event. Returns null when dropped. */
export function parseFirstPartyEvent(
  name: unknown,
  params: unknown,
  path?: unknown,
): FirstPartyRecord | null {
  if (typeof name !== "string" || !ALLOWED.has(name)) return null;
  const schema = SCHEMAS[name as FirstPartyEventName];
  const raw =
    params && typeof params === "object" && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};
  const clean: Record<string, string | number> = {};
  for (const [key, spec] of Object.entries(schema)) {
    const v = raw[key];
    if (v === undefined || v === null) {
      if (spec.optional) continue;
      return null;
    }
    const ok = validateParam(spec, v);
    if (ok === undefined) return null;
    clean[key] = ok;
  }
  const out: FirstPartyRecord = {
    name: name as FirstPartyEventName,
    params: clean,
  };
  if (typeof path === "string" && path.trim()) {
    out.path = sanitizePath(path).slice(0, 100);
  }
  return out;
}

export function neonAnalyticsStore(env: Env): AnalyticsStore {
  const sql = connect(env);
  return {
    async record(event) {
      await sql.query(
        `INSERT INTO analytics_event (id, name, params, path) VALUES ($1, $2, $3::jsonb, $4)`,
        [newId(), event.name, JSON.stringify(event.params), event.path ?? null],
      );
    },
    async list(limit = 50) {
      const rows = (await sql.query(
        `SELECT id, name, params, path, created_at FROM analytics_event
         ORDER BY created_at DESC LIMIT $1`,
        [Math.min(Math.max(limit, 1), 200)],
      )) as {
        id: string;
        name: string;
        params: Record<string, string | number> | null;
        path: string | null;
        created_at: string;
      }[];
      return rows.map((r) => ({
        id: r.id,
        name: r.name as FirstPartyEventName,
        params: r.params ?? {},
        ...(r.path ? { path: r.path } : {}),
        createdAt: new Date(r.created_at),
      }));
    },
    async countByName(since) {
      const rows = (
        since
          ? await sql.query(
              `SELECT name, count(*)::int AS n FROM analytics_event
               WHERE created_at >= $1 GROUP BY name`,
              [since.toISOString()],
            )
          : await sql.query(`SELECT name, count(*)::int AS n FROM analytics_event GROUP BY name`)
      ) as { name: string; n: number }[];
      return Object.fromEntries(rows.map((r) => [r.name, r.n]));
    },
  };
}

export function memoryAnalyticsStore(): AnalyticsStore {
  const rows: (FirstPartyRecord & { id: string; createdAt: Date })[] = [];
  return {
    async record(event) {
      rows.unshift({ ...event, id: newId(), createdAt: new Date() });
    },
    async list(limit = 50) {
      return rows.slice(0, limit);
    },
    async countByName(since) {
      const out: Record<string, number> = {};
      for (const r of rows) {
        if (since && r.createdAt < since) continue;
        out[r.name] = (out[r.name] ?? 0) + 1;
      }
      return out;
    },
  };
}

/** Fire-and-forget record; never throws into the request path. */
export async function recordFirstParty(
  store: AnalyticsStore,
  name: FirstPartyEventName,
  params: Record<string, unknown> = {},
  path?: string,
): Promise<void> {
  const parsed = parseFirstPartyEvent(name, params, path);
  if (!parsed) return;
  try {
    await store.record(parsed);
  } catch (error) {
    log("error", "analytics_event_write_failed", { name, ...errorFields(error) });
  }
}

/** Infer login / sign_up method from a Better Auth request path. */
export function authMethodFromPath(
  path: string | undefined | null,
): "password" | "google" | "code" | "sso" | null {
  const p = (path ?? "").toLowerCase();
  if (!p) return null;
  // OIDC authorize/consent is recorded as sso_authorize, not login.
  if (p.includes("oauth2")) return null;
  if (
    p.includes("sign-in/social") ||
    p.includes("callback/google") ||
    p.includes("sign-in/google")
  ) {
    return "google";
  }
  if (p.includes("callback/microsoft")) return "sso";
  if (p.includes(EMAIL_CODE_PATH)) return "code";
  if (p.includes("sign-in/email") || p.includes("sign-up/email")) return "password";
  return null;
}

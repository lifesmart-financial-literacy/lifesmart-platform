/**
 * Central API key registry helpers (hashed secrets only).
 * Plaintext is returned once on create/rotate and never stored.
 */
import { connect } from "./db";
import type { Env } from "./env";
import { background } from "./observability";
import { inNetworks } from "./orgs/security";

export const APP_IDS = [
  "home",
  "fq",
  "spzero",
  "lifebalance",
  "budget",
  "networth",
  "live",
  "balinca",
  "calculator",
  "accounts",
  "marketing",
  "cafe",
] as const;

export type AppId = (typeof APP_IDS)[number];

export const DEFAULT_SCOPE = "analytics:read";
export const DEFAULT_OVERLAP_HOURS = 24;

export type ApiKeyRecord = {
  id: string;
  app: string;
  label: string;
  scopes: string[];
  keyPrefix: string;
  keyHash: string;
  createdBy: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  replacedBy: string | null;
  replaces: string | null;
  /** Addresses or ranges it works from. Empty means anywhere. */
  allowedNetworks: string[];
  maxPerMinute: number | null;
};

/** What a check decided: 'ok', or why the key was refused. */
export type KeyOutcome = "ok" | "revoked" | "expired" | "wrong_app" | "network" | "rate";
export type KeyUse = {
  at: string;
  endpoint: string | null;
  ip: string | null;
  outcome: KeyOutcome;
};

export type KeyAuditEntry = {
  id: string;
  keyId: string | null;
  app: string;
  action: string;
  actor: string | null;
  detail: Record<string, unknown> | null;
  createdAt: Date;
};

export type PublicKey = {
  id: string;
  app: string;
  label: string;
  scopes: string[];
  keyPrefix: string;
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: "active" | "expired" | "revoked" | "overlapping";
  allowedNetworks: string[];
  maxPerMinute: number | null;
};

export type IntrospectResult = {
  active: boolean;
  app?: string;
  scopes?: string[];
  label?: string;
  expires_at?: string | null;
  key_id?: string;
  /** Why it is not active. Safe to log, not to show to whoever presented the key. */
  reason?: Exclude<KeyOutcome, "ok">;
  retry_after?: number;
};

export function isAppId(value: unknown): value is AppId {
  return typeof value === "string" && (APP_IDS as readonly string[]).includes(value);
}

export function keyStatus(row: ApiKeyRecord, now = Date.now()): PublicKey["status"] {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt.getTime() <= now) return "expired";
  if (row.replaces && !row.revokedAt) return "overlapping";
  return "active";
}

export function toPublicKey(row: ApiKeyRecord, now = Date.now()): PublicKey {
  return {
    id: row.id,
    app: row.app,
    label: row.label,
    scopes: [...row.scopes],
    keyPrefix: row.keyPrefix,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    status: keyStatus(row, now),
    allowedNetworks: [...row.allowedNetworks],
    maxPerMinute: row.maxPerMinute,
  };
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Constant-time compare of equal-length hex/base64url strings. */
export function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Generate a new plaintext key. Format: lsak_<app>_<random>. */
export function generatePlaintextKey(app: string): string {
  const rand = b64url(crypto.getRandomValues(new Uint8Array(24))).replace(/[^a-zA-Z0-9]/g, "");
  return `lsak_${app}_${rand}`;
}

export function keyPrefixOf(plaintext: string): string {
  return plaintext.slice(0, 16);
}

export async function hashKey(plaintext: string): Promise<string> {
  return sha256Hex(plaintext);
}

/**
 * Parse Authorization Bearer or X-API-Key. Returns null when missing/empty.
 */
export function extractBearerOrApiKey(headers: Headers): string | null {
  const x = headers.get("x-api-key")?.trim();
  if (x) return x;
  const auth = headers.get("authorization")?.trim();
  if (!auth) return null;
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return m?.[1]?.trim() || null;
}

/** Comma-separated ANALYTICS_API_KEY values (rotation overlap). */
export function parseLocalAnalyticsKeys(raw: string | undefined | null): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Constant-time check of a presented key against configured local secrets.
 * Returns "disabled" when no secrets are configured (fail closed → 503).
 */
export function verifyLocalAnalyticsKey(
  presented: string | null,
  configured: string | undefined | null,
): "ok" | "unauthorized" | "disabled" {
  const keys = parseLocalAnalyticsKeys(configured);
  if (!keys.length) return "disabled";
  if (!presented) return "unauthorized";
  let ok = false;
  for (const k of keys) {
    if (k.length === presented.length && timingSafeEqualString(k, presented)) ok = true;
  }
  return ok ? "ok" : "unauthorized";
}

export type KeyLimits = {
  allowedNetworks: string[];
  maxPerMinute: number | null;
  expiresAt: Date | null;
};

export type KeyStore = {
  create(input: {
    app: string;
    label: string;
    scopes: string[];
    keyPrefix: string;
    keyHash: string;
    createdBy: string | null;
    expiresAt?: Date | null;
    replaces?: string | null;
    allowedNetworks?: string[];
    maxPerMinute?: number | null;
  }): Promise<ApiKeyRecord>;
  setLimits(id: string, limits: KeyLimits): Promise<ApiKeyRecord | null>;
  recordUse(id: string, use: Omit<KeyUse, "at">): Promise<void>;
  listUse(id: string, limit?: number): Promise<KeyUse[]>;
  getById(id: string): Promise<ApiKeyRecord | null>;
  findByHash(hash: string): Promise<ApiKeyRecord | null>;
  list(app?: string): Promise<ApiKeyRecord[]>;
  markUsed(id: string): Promise<void>;
  revoke(id: string, at?: Date): Promise<ApiKeyRecord | null>;
  setExpiry(id: string, expiresAt: Date): Promise<ApiKeyRecord | null>;
  setReplacedBy(id: string, replacedBy: string): Promise<void>;
  audit(entry: {
    keyId?: string | null;
    app: string;
    action: string;
    actor?: string | null;
    detail?: Record<string, unknown> | null;
  }): Promise<void>;
  listAudit(app?: string, limit?: number): Promise<KeyAuditEntry[]>;
};

type Row = Record<string, unknown>;
const asDate = (v: unknown) => (v ? new Date(v as string) : null);

function toKey(r: Row): ApiKeyRecord {
  const scopes = Array.isArray(r.scopes)
    ? (r.scopes as string[])
    : typeof r.scopes === "string"
      ? (JSON.parse(r.scopes) as string[])
      : [DEFAULT_SCOPE];
  return {
    id: r.id as string,
    app: r.app as string,
    label: (r.label as string) ?? "",
    scopes,
    keyPrefix: r.key_prefix as string,
    keyHash: r.key_hash as string,
    createdBy: (r.created_by as string) ?? null,
    createdAt: asDate(r.created_at)!,
    lastUsedAt: asDate(r.last_used_at),
    expiresAt: asDate(r.expires_at),
    revokedAt: asDate(r.revoked_at),
    replacedBy: (r.replaced_by as string) ?? null,
    replaces: (r.replaces as string) ?? null,
    allowedNetworks: (r.allowed_networks as string[]) ?? [],
    maxPerMinute: r.max_per_minute == null ? null : Number(r.max_per_minute),
  };
}

function toAudit(r: Row): KeyAuditEntry {
  return {
    id: r.id as string,
    keyId: (r.key_id as string) ?? null,
    app: r.app as string,
    action: r.action as string,
    actor: (r.actor as string) ?? null,
    detail: (r.detail as Record<string, unknown>) ?? null,
    createdAt: asDate(r.created_at)!,
  };
}

export function neonKeyStore(env: Pick<Env, "DATABASE_URL">): KeyStore {
  const sql = connect(env);
  return {
    async create(input) {
      const id = crypto.randomUUID();
      const rows = (await sql.query(
        `INSERT INTO api_keys (
           id, app, label, scopes, key_prefix, key_hash, created_by, expires_at, replaces,
           allowed_networks, max_per_minute
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text[],$11)
         RETURNING *`,
        [
          id,
          input.app,
          input.label,
          input.scopes,
          input.keyPrefix,
          input.keyHash,
          input.createdBy,
          input.expiresAt ?? null,
          input.replaces ?? null,
          input.allowedNetworks ?? [],
          input.maxPerMinute ?? null,
        ],
      )) as Row[];
      return toKey(rows[0]!);
    },
    async getById(id) {
      const rows = (await sql.query(`SELECT * FROM api_keys WHERE id = $1`, [id])) as Row[];
      return rows[0] ? toKey(rows[0]) : null;
    },
    async findByHash(hash) {
      const rows = (await sql.query(`SELECT * FROM api_keys WHERE key_hash = $1`, [hash])) as Row[];
      return rows[0] ? toKey(rows[0]) : null;
    },
    async list(app) {
      const rows = (
        app
          ? await sql.query(`SELECT * FROM api_keys WHERE app = $1 ORDER BY created_at DESC`, [app])
          : await sql.query(`SELECT * FROM api_keys ORDER BY app, created_at DESC`)
      ) as Row[];
      return rows.map(toKey);
    },
    async markUsed(id) {
      await sql.query(`UPDATE api_keys SET last_used_at = now() WHERE id = $1`, [id]);
    },
    async setLimits(id, limits) {
      const rows = (await sql.query(
        `UPDATE api_keys SET allowed_networks = $2::text[], max_per_minute = $3, expires_at = $4
         WHERE id = $1 AND revoked_at IS NULL RETURNING *`,
        [id, limits.allowedNetworks, limits.maxPerMinute, limits.expiresAt?.toISOString() ?? null],
      )) as Row[];
      return rows[0] ? toKey(rows[0]) : null;
    },
    async recordUse(id, use) {
      await sql.query(
        `INSERT INTO api_key_use (key_id, endpoint, ip, outcome) VALUES ($1, $2, $3, $4)`,
        [id, use.endpoint, use.ip, use.outcome],
      );
    },
    async listUse(id, limit = 50) {
      const rows = (await sql.query(
        `SELECT at, endpoint, ip, outcome FROM api_key_use WHERE key_id = $1
         ORDER BY at DESC, id DESC LIMIT $2`,
        [id, limit],
      )) as Row[];
      return rows.map((r) => ({ ...r, at: asDate(r.at)!.toISOString() }) as KeyUse);
    },
    async revoke(id, at = new Date()) {
      const rows = (await sql.query(
        `UPDATE api_keys SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING *`,
        [id, at.toISOString()],
      )) as Row[];
      return rows[0] ? toKey(rows[0]) : null;
    },
    async setExpiry(id, expiresAt) {
      const rows = (await sql.query(
        `UPDATE api_keys SET expires_at = $2 WHERE id = $1 RETURNING *`,
        [id, expiresAt.toISOString()],
      )) as Row[];
      return rows[0] ? toKey(rows[0]) : null;
    },
    async setReplacedBy(id, replacedBy) {
      await sql.query(`UPDATE api_keys SET replaced_by = $2 WHERE id = $1`, [id, replacedBy]);
    },
    async audit(entry) {
      await sql.query(
        `INSERT INTO key_audit (id, key_id, app, action, actor, detail)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          crypto.randomUUID(),
          entry.keyId ?? null,
          entry.app,
          entry.action,
          entry.actor ?? null,
          entry.detail ? JSON.stringify(entry.detail) : null,
        ],
      );
    },
    async listAudit(app, limit = 100) {
      const rows = (
        app
          ? await sql.query(
              `SELECT * FROM key_audit WHERE app = $1 ORDER BY created_at DESC LIMIT $2`,
              [app, limit],
            )
          : await sql.query(`SELECT * FROM key_audit ORDER BY created_at DESC LIMIT $1`, [limit])
      ) as Row[];
      return rows.map(toAudit);
    },
  };
}

/** In-memory store for unit tests. */
export function memoryKeyStore(): KeyStore {
  const keys: ApiKeyRecord[] = [];
  const audits: KeyAuditEntry[] = [];
  const uses: (KeyUse & { id: string })[] = [];
  return {
    async create(input) {
      const row: ApiKeyRecord = {
        id: crypto.randomUUID(),
        app: input.app,
        label: input.label,
        scopes: [...input.scopes],
        keyPrefix: input.keyPrefix,
        keyHash: input.keyHash,
        createdBy: input.createdBy,
        createdAt: new Date(),
        lastUsedAt: null,
        expiresAt: input.expiresAt ?? null,
        revokedAt: null,
        replacedBy: null,
        replaces: input.replaces ?? null,
        allowedNetworks: input.allowedNetworks ?? [],
        maxPerMinute: input.maxPerMinute ?? null,
      };
      keys.push(row);
      return row;
    },
    async getById(id) {
      return keys.find((k) => k.id === id) ?? null;
    },
    async findByHash(hash) {
      return keys.find((k) => k.keyHash === hash) ?? null;
    },
    async list(app) {
      return keys
        .filter((k) => !app || k.app === app)
        .slice()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    async markUsed(id) {
      const k = keys.find((x) => x.id === id);
      if (k) k.lastUsedAt = new Date();
    },
    async setLimits(id, limits) {
      const k = keys.find((x) => x.id === id && !x.revokedAt);
      return k ? Object.assign(k, limits) : null;
    },
    async recordUse(id, use) {
      uses.unshift({ ...use, id, at: new Date().toISOString() });
    },
    async listUse(id, limit = 50) {
      return uses.filter((u) => u.id === id).slice(0, limit);
    },
    async revoke(id, at = new Date()) {
      const k = keys.find((x) => x.id === id && !x.revokedAt);
      if (!k) return null;
      k.revokedAt = at;
      return k;
    },
    async setExpiry(id, expiresAt) {
      const k = keys.find((x) => x.id === id);
      if (!k) return null;
      k.expiresAt = expiresAt;
      return k;
    },
    async setReplacedBy(id, replacedBy) {
      const k = keys.find((x) => x.id === id);
      if (k) k.replacedBy = replacedBy;
    },
    async audit(entry) {
      audits.push({
        id: crypto.randomUUID(),
        keyId: entry.keyId ?? null,
        app: entry.app,
        action: entry.action,
        actor: entry.actor ?? null,
        detail: entry.detail ?? null,
        createdAt: new Date(),
      });
    },
    async listAudit(app, limit = 100) {
      return audits
        .filter((a) => !app || a.app === app)
        .slice()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
    },
  };
}

export async function createApiKey(
  store: KeyStore,
  opts: {
    app: string;
    label?: string;
    scopes?: string[];
    createdBy?: string | null;
    plaintext?: string;
    replaces?: string | null;
    auditAction?: string;
  } & Partial<KeyLimits>,
): Promise<{ record: ApiKeyRecord; plaintext: string }> {
  if (!isAppId(opts.app)) throw new Error(`unknown app "${opts.app}"`);
  const plaintext = opts.plaintext ?? generatePlaintextKey(opts.app);
  const record = await store.create({
    app: opts.app,
    label: (opts.label ?? "analytics").trim().slice(0, 80) || "analytics",
    scopes: opts.scopes?.length ? opts.scopes : [DEFAULT_SCOPE],
    keyPrefix: keyPrefixOf(plaintext),
    keyHash: await hashKey(plaintext),
    createdBy: opts.createdBy ?? null,
    replaces: opts.replaces ?? null,
    expiresAt: opts.expiresAt,
    allowedNetworks: opts.allowedNetworks,
    maxPerMinute: opts.maxPerMinute,
  });
  await store.audit({
    keyId: record.id,
    app: record.app,
    action: opts.auditAction ?? "key.created",
    actor: opts.createdBy ?? null,
    detail: { label: record.label, scopes: record.scopes, prefix: record.keyPrefix },
  });
  return { record, plaintext };
}

/**
 * Issue a new key and schedule the previous active key(s) for revocation after the overlap window.
 * During the window both old and new hashes verify as active.
 */
export async function rotateApiKey(
  store: KeyStore,
  opts: {
    app: string;
    label?: string;
    createdBy?: string | null;
    overlapHours?: number;
    keyId?: string;
  },
): Promise<{ record: ApiKeyRecord; plaintext: string; retiring: ApiKeyRecord[] }> {
  if (!isAppId(opts.app)) throw new Error(`unknown app "${opts.app}"`);
  const overlapMs = Math.max(0, (opts.overlapHours ?? DEFAULT_OVERLAP_HOURS) * 3600 * 1000);
  const all = await store.list(opts.app);
  const retiring = opts.keyId
    ? all.filter((k) => k.id === opts.keyId && !k.revokedAt)
    : all.filter((k) => !k.revokedAt && (!k.expiresAt || k.expiresAt.getTime() > Date.now()));
  // The new key does what the old one did: same scopes and limits, and the same lifetime again.
  const old = opts.keyId ? retiring[0] : undefined;
  const lifetime = old?.expiresAt && old.expiresAt.getTime() - old.createdAt.getTime();
  const { record, plaintext } = await createApiKey(store, {
    app: opts.app,
    label: opts.label,
    scopes: old?.scopes,
    allowedNetworks: old?.allowedNetworks,
    maxPerMinute: old?.maxPerMinute,
    expiresAt: lifetime ? new Date(Date.now() + lifetime) : null,
    createdBy: opts.createdBy,
    replaces: retiring[0]?.id ?? null,
    auditAction: "key.rotated_in",
  });
  const expiresAt = new Date(Date.now() + overlapMs);
  for (const old of retiring) {
    await store.setReplacedBy(old.id, record.id);
    if (overlapMs === 0) await store.revoke(old.id);
    else await store.setExpiry(old.id, expiresAt);
    await store.audit({
      keyId: old.id,
      app: opts.app,
      action: "key.rotated_out",
      actor: opts.createdBy ?? null,
      detail: {
        replacedBy: record.id,
        expiresAt: expiresAt.toISOString(),
        overlapHours: opts.overlapHours ?? DEFAULT_OVERLAP_HOURS,
      },
    });
  }
  return { record, plaintext, retiring };
}

export async function revokeApiKey(
  store: KeyStore,
  opts: { id: string; actor?: string | null },
): Promise<ApiKeyRecord | null> {
  const row = await store.revoke(opts.id);
  if (row) {
    await store.audit({
      keyId: row.id,
      app: row.app,
      action: "key.revoked",
      actor: opts.actor ?? null,
      detail: { prefix: row.keyPrefix },
    });
  }
  return row;
}

/**
 * Checks a key and its limits, and records the use. `ip` and `endpoint` describe the request the
 * app received, so a key tied to a network is refused when the app does not say where it came from.
 */
export async function introspectKey(
  store: KeyStore,
  plaintext: string,
  opts: {
    expectedApp?: string;
    ip?: string | null;
    endpoint?: string | null;
    /** Counts one request in this minute. */
    hit?: (keyId: string, max: number) => Promise<{ ok: boolean; retryAfterSec: number }>;
  } = {},
): Promise<IntrospectResult> {
  if (!plaintext) return { active: false };
  const row = await store.findByHash(await hashKey(plaintext));
  if (!row) return { active: false };
  let outcome: KeyOutcome = "ok";
  let retryAfter: number | undefined;
  if (row.revokedAt) outcome = "revoked";
  else if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) outcome = "expired";
  else if (opts.expectedApp && row.app !== opts.expectedApp) outcome = "wrong_app";
  else if (row.allowedNetworks.length && !inNetworks(opts.ip, row.allowedNetworks)) {
    outcome = "network";
  } else if (row.maxPerMinute && opts.hit) {
    const hit = await opts.hit(row.id, row.maxPerMinute);
    if (!hit.ok) {
      outcome = "rate";
      retryAfter = hit.retryAfterSec;
    }
  }
  const use = { endpoint: opts.endpoint ?? null, ip: opts.ip ?? null, outcome };
  background(
    "key-use",
    Promise.all([
      store.recordUse(row.id, use),
      outcome === "ok" ? store.markUsed(row.id) : undefined,
    ]),
  );
  if (outcome !== "ok") {
    return {
      active: false,
      app: row.app,
      scopes: row.scopes,
      key_id: row.id,
      reason: outcome,
      ...(retryAfter ? { retry_after: retryAfter } : {}),
    };
  }
  return {
    active: true,
    app: row.app,
    scopes: row.scopes,
    label: row.label,
    expires_at: row.expiresAt?.toISOString() ?? null,
    key_id: row.id,
  };
}

/** Authenticate the introspect endpoint itself (shared server-to-server secret). */
export function verifyIntrospectCaller(
  headers: Headers,
  secret: string | undefined | null,
): "ok" | "unauthorized" | "disabled" {
  const configured = secret?.trim();
  if (!configured) return "disabled";
  const presented = headers.get("x-lifesmart-keys-token")?.trim() || extractBearerOrApiKey(headers);
  if (!presented) return "unauthorized";
  return presented.length === configured.length && timingSafeEqualString(presented, configured)
    ? "ok"
    : "unauthorized";
}

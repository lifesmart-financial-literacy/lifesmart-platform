/** Tokens for the MCP server: a hash to check them and a sealed copy for the owner. */
import { newLinkToken, hashLinkToken } from "../account/tokens";
import type { Sql } from "../db";
import type { Env } from "../env";
import { seal, unseal } from "../secrets";
import { assertHumzaDeveloperAccess, type Refusal } from "./guard";
import type { McpCaller } from "./identity";

export const SCOPES = ["read", "write", "destructive"] as const;
export type Scope = (typeof SCOPES)[number];

export const TOKEN_PREFIX = "lsmcp_";
export const TOKEN_DAYS = { default: 30, max: 90 } as const;
/** Live tokens at once. More than this and nobody remembers what each is for. */
export const TOKENS_MAX = 10;

export type TokenStatus = "active" | "expired" | "revoked";

export interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  /** Endpoint names this token is limited to inside its scopes. Empty means all. */
  permissions: string[];
  status: TokenStatus;
  createdAt: string;
  /** Null means it never ends. */
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** Whether the encrypted copy can be opened for the owner. */
  copyable: boolean;
  requestCount: number;
  failureCount: number;
  lastRequestAt: string | null;
}

const iso = (value: unknown) => new Date(value as string).toISOString();
const isoOrNull = (value: unknown) => (value ? iso(value) : null);

const COLUMNS = `id, name, prefix, scopes, permissions, created_at, expires_at, last_used_at,
  revoked_at, (secret IS NOT NULL) AS copyable`;

const SUMMARY = `coalesce(r.request_count, 0)::int AS request_count,
  coalesce(r.failure_count, 0)::int AS failure_count, r.last_request_at`;
const SUMMARY_JOIN = `LEFT JOIN LATERAL (
  SELECT count(*)::int AS request_count,
         count(*) FILTER (WHERE outcome <> 'ok')::int AS failure_count,
         max(at) AS last_request_at
  FROM mcp_request WHERE token_id = t.id
) r ON true`;

function toRow(row: Record<string, unknown>): TokenRow {
  const expiresAt = row.expires_at ? iso(row.expires_at) : null;
  const expired = expiresAt !== null && new Date(expiresAt).getTime() <= Date.now();
  return {
    id: String(row.id),
    name: String(row.name),
    prefix: String(row.prefix),
    scopes: row.scopes as Scope[],
    permissions: Array.isArray(row.permissions) ? (row.permissions as string[]) : [],
    status: row.revoked_at ? "revoked" : expired ? "expired" : "active",
    createdAt: iso(row.created_at),
    expiresAt,
    lastUsedAt: isoOrNull(row.last_used_at),
    revokedAt: isoOrNull(row.revoked_at),
    copyable: Boolean(row.copyable),
    requestCount: Number(row.request_count ?? 0),
    failureCount: Number(row.failure_count ?? 0),
    lastRequestAt: isoOrNull(row.last_request_at),
  };
}

/** The newest hundred. Old ones go with the nightly clean-up. */
export const listTokens = async (sql: Sql, userId: string): Promise<TokenRow[]> =>
  (
    await sql.query(
      `SELECT t.id, t.name, t.prefix, t.scopes, t.permissions, t.created_at, t.expires_at,
              t.last_used_at, t.revoked_at, (t.secret IS NOT NULL) AS copyable, ${SUMMARY}
       FROM mcp_token t ${SUMMARY_JOIN}
       WHERE t.user_id = $1 ORDER BY t.created_at DESC, t.id LIMIT 100`,
      [userId],
    )
  ).map(toRow);

export async function getToken(sql: Sql, userId: string, id: string): Promise<TokenRow | null> {
  const [row] = await sql.query(
    `SELECT t.id, t.name, t.prefix, t.scopes, t.permissions, t.created_at, t.expires_at,
            t.last_used_at, t.revoked_at, (t.secret IS NOT NULL) AS copyable, ${SUMMARY}
     FROM mcp_token t ${SUMMARY_JOIN}
     WHERE t.id = $1 AND t.user_id = $2`,
    [id, userId],
  );
  return row ? toRow(row) : null;
}

export interface NewToken {
  name: string;
  scopes: Scope[];
  permissions: string[];
  /** Null means it never ends. */
  days: number | null;
}

export type KnownEndpoint = (name: string) => boolean;

function readAllPermissions(body: Record<string, unknown>): boolean {
  return (
    body.allPermissions === true ||
    ["true", "on", "1", "yes"].includes(String(body.allPermissions ?? "").toLowerCase())
  );
}

function readName(body: Record<string, unknown>): string | null {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  return name && name.length <= 60 ? name : null;
}

function readScopes(body: Record<string, unknown>): Scope[] | null {
  const asked = [body.scopes].flat().filter((s) => s !== undefined && s !== null && s !== "");
  const scopes = SCOPES.filter((s) => asked.includes(s));
  return scopes.length && asked.every((s) => SCOPES.includes(s as Scope)) ? scopes : null;
}

function readPermissions(
  body: Record<string, unknown>,
  knownEndpoint: KnownEndpoint,
): string[] | string {
  const asked = [body.permissions].flat().filter((p) => p !== undefined && p !== null && p !== "");
  const permissions: string[] = [];
  for (const value of asked) {
    if (typeof value !== "string") return "Choose endpoints from the list.";
    const name = value.trim();
    if (!name) continue;
    if (!knownEndpoint(name)) return `There is no endpoint called ${name.slice(0, 80)}.`;
    if (!permissions.includes(name)) permissions.push(name);
  }
  return permissions;
}

/** Days until a token ends. Null is no end, undefined is a value we cannot use. */
export function parseTokenDays(value: unknown): number | null | undefined {
  if (value === null || value === "" || value === "never" || value === "none") return null;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (text === "never" || text === "none" || text === "") return null;
    if (!/^\d+$/.test(text)) return undefined;
    value = Number(text);
  }
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  if (value < 1 || value > TOKEN_DAYS.max) return undefined;
  return value;
}

/** Reads what the form or a program sent. A string is what to tell them. */
export function parseNewToken(
  body: Record<string, unknown>,
  knownEndpoint: KnownEndpoint,
): NewToken | string {
  const name = readName(body);
  if (!name) return "Give the token a name of up to 60 characters.";
  const raw = body.days === undefined || body.days === "" ? TOKEN_DAYS.default : body.days;
  const days = parseTokenDays(raw);
  if (days === undefined) {
    return `A token lasts between 1 and ${TOKEN_DAYS.max} days, or it can have no end.`;
  }
  if (readAllPermissions(body)) return { name, scopes: [...SCOPES], permissions: [], days };
  const scopes = readScopes(body);
  if (!scopes) return "Choose what the token may do: read, write or destructive.";
  const permissions = readPermissions(body, knownEndpoint);
  if (typeof permissions === "string") return permissions;
  return { name, scopes, permissions, days };
}

export function parseTokenSettings(
  body: Record<string, unknown>,
  knownEndpoint: KnownEndpoint,
): { name: string; scopes: Scope[]; permissions: string[] } | string {
  const name = readName(body);
  if (!name) return "Give the token a name of up to 60 characters.";
  if (readAllPermissions(body)) return { name, scopes: [...SCOPES], permissions: [] };
  const scopes = readScopes(body);
  if (!scopes) return "Choose what the token may do: read, write or destructive.";
  const permissions = readPermissions(body, knownEndpoint);
  if (typeof permissions === "string") return permissions;
  return { name, scopes, permissions };
}

const insert = (
  id: string,
  userId: string,
  hash: string,
  prefix: string,
  t: NewToken,
  sealed: string,
) => ({
  text: `INSERT INTO mcp_token
           (id, user_id, name, token_hash, prefix, scopes, permissions, expires_at, secret)
         VALUES ($1, $2, $3, $4, $5, $6, $7::text[],
           CASE WHEN $8::int IS NULL THEN NULL ELSE now() + make_interval(days => $8::int) END,
           $9)
         RETURNING ${COLUMNS}`,
  params: [id, userId, t.name, hash, prefix, t.scopes, t.permissions, t.days, sealed],
});

async function fresh() {
  const { token } = await newLinkToken();
  const secret = `${TOKEN_PREFIX}${token}`;
  return {
    id: crypto.randomUUID(),
    secret,
    hash: await hashLinkToken(secret),
    prefix: secret.slice(0, TOKEN_PREFIX.length + 4),
  };
}

/** The only moment the secret exists outside the owner's hands. Null: too many live tokens. */
export async function mintToken(
  sql: Sql,
  env: Env,
  userId: string,
  wanted: NewToken,
): Promise<{ secret: string; token: TokenRow } | null> {
  const [count] = await sql.query(
    `SELECT count(*)::int AS n FROM mcp_token
     WHERE user_id = $1 AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > now())`,
    [userId],
  );
  if (Number(count?.n ?? 0) >= TOKENS_MAX) return null;
  const made = await fresh();
  const { text, params } = insert(
    made.id,
    userId,
    made.hash,
    made.prefix,
    wanted,
    await seal(env, made.secret),
  );
  const [row] = await sql.query(text, params);
  return { secret: made.secret, token: toRow(row!) };
}

/** A new secret with the same name, scopes and length. The old one stops in the same moment. */
export async function rotateToken(
  sql: Sql,
  env: Env,
  userId: string,
  id: string,
): Promise<{ secret: string; token: TokenRow } | null> {
  const [old] = await sql.query(
    `SELECT name, scopes, permissions,
            CASE WHEN expires_at IS NULL THEN NULL
                 ELSE greatest(1, round(extract(epoch FROM expires_at - created_at) / 86400))::int
            END AS days
     FROM mcp_token WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > now())`,
    [id, userId],
  );
  if (!old) return null;
  const made = await fresh();
  const [rows] = await sql.transaction([
    insert(
      made.id,
      userId,
      made.hash,
      made.prefix,
      {
        name: String(old.name),
        scopes: old.scopes as Scope[],
        permissions: ((old.permissions as string[] | null) ?? []).slice(),
        days: old.days === null ? null : Number(old.days),
      },
      await seal(env, made.secret),
    ),
    {
      text: `UPDATE mcp_token SET revoked_at = now(), replaced_by = $1 WHERE id = $2`,
      params: [made.id, id],
    },
  ]);
  return { secret: made.secret, token: toRow(rows![0]!) };
}

/** Renames a token and changes what it may do. */
export async function updateTokenSettings(
  sql: Sql,
  userId: string,
  id: string,
  settings: { name: string; scopes: Scope[]; permissions: string[] },
): Promise<TokenRow | null> {
  const [row] = await sql.query(
    `UPDATE mcp_token SET name = $3, scopes = $4::text[], permissions = $5::text[]
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING ${COLUMNS}`,
    [id, userId, settings.name, settings.scopes, settings.permissions],
  );
  return row ? toRow(row) : null;
}

/** Sets how long it lasts from now. Null removes the end. */
export async function setTokenExpiry(
  sql: Sql,
  userId: string,
  id: string,
  days: number | null,
): Promise<TokenRow | null> {
  const [row] = await sql.query(
    `UPDATE mcp_token SET expires_at =
       CASE WHEN $3::int IS NULL THEN NULL ELSE now() + make_interval(days => $3::int) END
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING ${COLUMNS}`,
    [id, userId, days],
  );
  return row ? toRow(row) : null;
}

export async function revokeToken(sql: Sql, userId: string, id: string): Promise<TokenRow | null> {
  const [row] = await sql.query(
    `UPDATE mcp_token SET revoked_at = coalesce(revoked_at, now())
     WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [id, userId],
  );
  return row ? toRow(row) : null;
}

/** Removes a token that has already ended. Active tokens must be revoked first. */
export async function deleteToken(sql: Sql, userId: string, id: string): Promise<TokenRow | null> {
  const [row] = await sql.query(
    `DELETE FROM mcp_token
     WHERE id = $1 AND user_id = $2
       AND (revoked_at IS NOT NULL OR (expires_at IS NOT NULL AND expires_at <= now()))
     RETURNING ${COLUMNS}`,
    [id, userId],
  );
  return row ? toRow(row) : null;
}

export type TokenSecret =
  { ok: true; secret: string } | { ok: false; why: "missing" | "uncopyable" };

/** Opens the sealed copy for the owner. Old tokens have no copy and must be replaced. */
export async function revealTokenSecret(
  sql: Sql,
  env: Env,
  userId: string,
  id: string,
): Promise<TokenSecret> {
  const [row] = await sql.query(`SELECT secret FROM mcp_token WHERE id = $1 AND user_id = $2`, [
    id,
    userId,
  ]);
  if (!row) return { ok: false, why: "missing" };
  if (!row.secret) return { ok: false, why: "uncopyable" };
  return { ok: true, secret: await unseal(env, String(row.secret)) };
}

export type TokenRefusal = Refusal | "missing" | "unknown" | "revoked" | "expired";

export type TokenCheck =
  | {
      ok: true;
      caller: McpCaller;
      scopes: Scope[];
      permissions: string[];
      name: string;
    }
  | { ok: false; why: TokenRefusal; tokenId?: string; user?: { id: string; email: string } };

/** `Authorization: Bearer ...` and nowhere else: addresses end up in logs. */
export function bearer(headers: Headers): string | null {
  const [, value] = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "") ?? [];
  return value?.startsWith(TOKEN_PREFIX) && value.length < 200 ? value : null;
}

/**
 * Everything about one token and the account behind it, in one read, on every request. Nothing is
 * remembered between requests, so a revoked token or a disabled account stops at once.
 */
export async function checkToken(sql: Sql, headers: Headers): Promise<TokenCheck> {
  const secret = bearer(headers);
  if (!secret) return { ok: false, why: "missing" };
  const [row] = await sql.query(
    `SELECT t.id AS token_id, t.name AS token_name, t.scopes, t.permissions,
            t.expires_at, t.revoked_at,
            t.last_used_at, u.id, u.email, u.email_verified, u.name, u.image, u.role,
            coalesce(u.banned, false) AS banned, u.two_factor_enabled, u.created_at, u.updated_at,
            l.offboarded_at
     FROM mcp_token t JOIN "user" u ON u.id = t.user_id
     LEFT JOIN user_lifecycle l ON l.user_id = u.id WHERE t.token_hash = $1`,
    [await hashLinkToken(secret)],
  );
  if (!row) return { ok: false, why: "unknown" };
  const tokenId = String(row.token_id);
  const user = { id: String(row.id), email: String(row.email) };
  const refuse = (why: TokenRefusal): TokenCheck => ({ ok: false, why, tokenId, user });
  // The person first: a token in the wrong hands says nothing about its own state.
  const refusal = assertHumzaDeveloperAccess({
    ...user,
    emailVerified: row.email_verified === true,
    banned: row.banned === true,
    offboarded: Boolean(row.offboarded_at),
  });
  if (refusal) return refuse(refusal);
  if (row.revoked_at) return refuse("revoked");
  const expiresAt = row.expires_at ? new Date(row.expires_at as string) : null;
  if (expiresAt && expiresAt.getTime() <= Date.now()) return refuse("expired");
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at as string).getTime() > 60_000) {
    await sql.query(`UPDATE mcp_token SET last_used_at = now() WHERE id = $1`, [tokenId]);
  }
  return {
    ok: true,
    scopes: row.scopes as Scope[],
    permissions: Array.isArray(row.permissions) ? (row.permissions as string[]) : [],
    name: String(row.token_name),
    caller: {
      tokenId,
      expiresAt,
      user: {
        ...user,
        emailVerified: true,
        name: String(row.name ?? ""),
        image: (row.image as string | null) ?? null,
        role: (row.role as string | null) ?? null,
        banned: false,
        twoFactorEnabled: row.two_factor_enabled === true,
        createdAt: new Date(row.created_at as string),
        updatedAt: new Date(row.updated_at as string),
      },
    },
  };
}

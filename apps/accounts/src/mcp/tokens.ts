/** Tokens for the MCP server: made once, shown once, kept only as a hash. */
import { newLinkToken, hashLinkToken } from "../account/tokens";
import type { Sql } from "../db";
import { assertHumzaDeveloperAccess, type Refusal } from "./guard";
import type { McpCaller } from "./identity";

export const SCOPES = ["read", "write", "destructive"] as const;
export type Scope = (typeof SCOPES)[number];

export const TOKEN_PREFIX = "lsmcp_";
export const TOKEN_DAYS = { default: 30, max: 90 } as const;
/** Live tokens at once. More than this and nobody remembers what each is for. */
export const TOKENS_MAX = 10;

export interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  status: "active" | "expired" | "revoked";
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

const iso = (value: unknown) => new Date(value as string).toISOString();

const COLUMNS = `id, name, prefix, scopes, created_at, expires_at, last_used_at, revoked_at`;

function toRow(row: Record<string, unknown>): TokenRow {
  const expired = new Date(row.expires_at as string).getTime() <= Date.now();
  return {
    id: String(row.id),
    name: String(row.name),
    prefix: String(row.prefix),
    scopes: row.scopes as Scope[],
    status: row.revoked_at ? "revoked" : expired ? "expired" : "active",
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    lastUsedAt: row.last_used_at ? iso(row.last_used_at) : null,
    revokedAt: row.revoked_at ? iso(row.revoked_at) : null,
  };
}

/** The newest hundred. Old ones go with the nightly clean-up. */
export const listTokens = async (sql: Sql, userId: string): Promise<TokenRow[]> =>
  (
    await sql.query(
      `SELECT ${COLUMNS} FROM mcp_token WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 100`,
      [userId],
    )
  ).map(toRow);

export interface NewToken {
  name: string;
  scopes: Scope[];
  days: number;
}

/** Reads what the form or a program sent. A string is what to tell them. */
export function parseNewToken(body: Record<string, unknown>): NewToken | string {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 60) return "Give the token a name of up to 60 characters.";
  const asked = [body.scopes].flat().filter((s) => s !== undefined && s !== null && s !== "");
  const scopes = SCOPES.filter((s) => asked.includes(s));
  if (!scopes.length || asked.some((s) => !SCOPES.includes(s as Scope))) {
    return "Choose what the token may do: read, write or destructive.";
  }
  const days = body.days === undefined || body.days === "" ? TOKEN_DAYS.default : Number(body.days);
  if (!Number.isInteger(days) || days < 1 || days > TOKEN_DAYS.max) {
    return `A token lasts between 1 and ${TOKEN_DAYS.max} days.`;
  }
  return { name, scopes, days };
}

const insert = (id: string, userId: string, hash: string, prefix: string, t: NewToken) => ({
  text: `INSERT INTO mcp_token (id, user_id, name, token_hash, prefix, scopes, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7)) RETURNING ${COLUMNS}`,
  params: [id, userId, t.name, hash, prefix, t.scopes, t.days],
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
  userId: string,
  wanted: NewToken,
): Promise<{ secret: string; token: TokenRow } | null> {
  const [count] = await sql.query(
    `SELECT count(*)::int AS n FROM mcp_token
     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [userId],
  );
  if (Number(count?.n ?? 0) >= TOKENS_MAX) return null;
  const made = await fresh();
  const { text, params } = insert(made.id, userId, made.hash, made.prefix, wanted);
  const [row] = await sql.query(text, params);
  return { secret: made.secret, token: toRow(row!) };
}

/** A new secret with the same name, scopes and length. The old one stops in the same moment. */
export async function rotateToken(
  sql: Sql,
  userId: string,
  id: string,
): Promise<{ secret: string; token: TokenRow } | null> {
  const [old] = await sql.query(
    `SELECT name, scopes,
            greatest(1, round(extract(epoch FROM expires_at - created_at) / 86400))::int AS days
     FROM mcp_token WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
    [id, userId],
  );
  if (!old) return null;
  const made = await fresh();
  const [rows] = await sql.transaction([
    insert(made.id, userId, made.hash, made.prefix, {
      name: String(old.name),
      scopes: old.scopes as Scope[],
      days: Number(old.days),
    }),
    {
      text: `UPDATE mcp_token SET revoked_at = now(), replaced_by = $1 WHERE id = $2`,
      params: [made.id, id],
    },
  ]);
  return { secret: made.secret, token: toRow(rows![0]!) };
}

export async function revokeToken(sql: Sql, userId: string, id: string): Promise<TokenRow | null> {
  const [row] = await sql.query(
    `UPDATE mcp_token SET revoked_at = coalesce(revoked_at, now())
     WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [id, userId],
  );
  return row ? toRow(row) : null;
}

export type TokenRefusal = Refusal | "missing" | "unknown" | "revoked" | "expired";

export type TokenCheck =
  | { ok: true; caller: McpCaller; scopes: Scope[]; name: string }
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
    `SELECT t.id AS token_id, t.name AS token_name, t.scopes, t.expires_at, t.revoked_at,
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
  const expiresAt = new Date(row.expires_at as string);
  if (expiresAt.getTime() <= Date.now()) return refuse("expired");
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at as string).getTime() > 60_000) {
    await sql.query(`UPDATE mcp_token SET last_used_at = now() WHERE id = $1`, [tokenId]);
  }
  return {
    ok: true,
    scopes: row.scopes as Scope[],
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

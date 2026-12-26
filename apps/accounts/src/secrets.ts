import {
  constantTimeEqual,
  makeSignature,
  symmetricDecrypt,
  symmetricEncrypt,
} from "better-auth/crypto";
import type { Sql } from "./db";
import type { Env } from "./env";

/**
 * The secrets that sign cookies and encrypt what we store, newest first, so one can be replaced
 * without signing everyone out. docs/infrastructure/secret-rotation.md has the steps.
 *
 * BETTER_AUTH_SECRET_V1, _V2 and so on hold one version each. `npm run rotate-auth-secret` adds the
 * next one without having to read the others, which Cloudflare does not allow.
 * BETTER_AUTH_SECRETS is the same in one value: "2:<newest>,1:<older>".
 * BETTER_AUTH_SECRET is the one from before there were versions, and still counts as the oldest.
 */
type SecretEnv = Pick<
  Env,
  "BETTER_AUTH_SECRET" | "BETTER_AUTH_SECRETS" | "BETTER_AUTH_OLD_SIGNATURES"
> & { [name: `BETTER_AUTH_SECRET_V${number}`]: string | undefined };

export interface Versioned {
  version: number;
  value: string;
}

/** Null when there are no versions. Throws when they are written wrongly. */
export function versionedSecrets(env: SecretEnv): Versioned[] | null {
  const raw = env.BETTER_AUTH_SECRETS?.trim();
  const single = Object.entries(env).flatMap(([name, value]) => {
    const [, version] = /^BETTER_AUTH_SECRET_V(\d+)$/.exec(name) ?? [];
    return version && typeof value === "string" && value.trim()
      ? [{ version: Number(version), value: value.trim() }]
      : [];
  });
  if (!raw && !single.length) return null;
  const listed = (raw ? raw.split(",") : []).map((part) => {
    const [, version, value] = /^\s*(\d+):(\S+)\s*$/.exec(part) ?? [];
    if (!version || !value) throw new Error("BETTER_AUTH_SECRETS must look like 2:new,1:old");
    return { version: Number(version), value };
  });
  const list = single.length
    ? [...single, ...listed].sort((a, b) => b.version - a.version)
    : listed;
  if (new Set(list.map((s) => s.version)).size !== list.length)
    throw new Error("BETTER_AUTH_SECRETS uses a version twice");
  return list;
}

/** What Better Auth's own encryption takes: one secret, or every version we can still read. */
export function encryptionKey(env: SecretEnv) {
  const list = versionedSecrets(env);
  if (!list) return env.BETTER_AUTH_SECRET;
  return {
    keys: new Map(list.map((s) => [s.version, s.value])),
    currentVersion: list[0]!.version,
    legacySecret: env.BETTER_AUTH_SECRET || undefined,
  };
}

export const currentSecret = (env: SecretEnv) =>
  versionedSecrets(env)?.[0]?.value ?? env.BETTER_AUTH_SECRET;

/** Older secrets whose signatures still count. None after a leak: see BETTER_AUTH_OLD_SIGNATURES. */
export function olderSecrets(env: SecretEnv): string[] {
  if (env.BETTER_AUTH_OLD_SIGNATURES === "refuse") return [];
  const current = currentSecret(env);
  const all = [...(versionedSecrets(env) ?? []).map((s) => s.value), env.BETTER_AUTH_SECRET];
  return [...new Set(all)].filter((s) => s && s !== current);
}

export const seal = (env: SecretEnv, data: string) =>
  symmetricEncrypt({ key: encryptionKey(env), data });
export const unseal = (env: SecretEnv, data: string) =>
  symmetricDecrypt({ key: encryptionKey(env), data });

/**
 * Better Auth only believes cookies signed with the newest secret. This signs ours again when an
 * older one made them, so people stay signed in. Their next page then sets the new cookie.
 */
export async function withCurrentSignatures(
  env: SecretEnv,
  prefix: string,
  cookieHeader: string,
): Promise<string> {
  const older = olderSecrets(env);
  if (!older.length) return cookieHeader;
  const current = currentSecret(env);
  const ours = new RegExp(`^(__Secure-|__Host-)?${prefix}\\.`);
  const parts = await Promise.all(
    cookieHeader.split(/;\s*/).map(async (part) => {
      const eq = part.indexOf("=");
      const name = part.slice(0, eq);
      if (!ours.test(name)) return part;
      let value: string;
      try {
        value = decodeURIComponent(part.slice(eq + 1));
      } catch {
        return part;
      }
      const dot = value.lastIndexOf(".");
      const [text, signature] = [value.slice(0, dot), value.slice(dot + 1)];
      // A base64 SHA-256. Anything else is not a signed cookie.
      if (dot < 1 || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return part;
      for (const secret of older) {
        if (constantTimeEqual(await makeSignature(text, secret), signature)) {
          return `${name}=${encodeURIComponent(`${text}.${await makeSignature(text, current)}`)}`;
        }
      }
      return part;
    }),
  );
  return parts.join("; ");
}

/** Everything encrypted in the database. `json`: Better Auth wraps this one in quotes. */
const SEALED = [
  { table: "jwks", column: "private_key", key: "id", json: true },
  { table: "two_factor", column: "secret", key: "id" },
  { table: "two_factor", column: "backup_codes", key: "id" },
  { table: "webhook_endpoint", column: "secret", key: "id" },
  { table: "organisation_connection", column: "secret", key: "id" },
  { table: "organisation_directory", column: "secret", key: "organisation_id" },
  { table: "mcp_token", column: "secret", key: "id" },
] as const;

/** How a value starts when this version of the secret encrypted it. */
const startOf = (version: number, json: boolean) => `${json ? '"' : ""}$ba$${version}$`;

/** How many stored values still need an older secret to be read. */
export async function sealedWithOlder(env: SecretEnv, sql: Sql): Promise<number> {
  const list = versionedSecrets(env);
  if (!list) return 0;
  const [row] = await sql.query(
    `SELECT (${SEALED.map(
      (s, i) =>
        `(SELECT count(*) FROM ${s.table} WHERE ${s.column} IS NOT NULL
          AND NOT starts_with(${s.column}, $${i + 1}))`,
    ).join(" + ")})::int AS n`,
    SEALED.map((s) => startOf(list[0]!.version, "json" in s)),
  );
  return Number(row?.n ?? 0);
}

const PER_RUN = 100;

/** Hourly: encrypts what older secrets encrypted with the newest one, so the older can go. */
export async function resealSecrets(deps: { env: Env; sql: Sql }) {
  const list = versionedSecrets(deps.env);
  if (!list) return { resealed: 0, waiting: 0 };
  let resealed = 0;
  let unreadable = 0;
  for (const s of SEALED) {
    const json = "json" in s;
    const rows = await deps.sql.query(
      `SELECT ${s.key} AS key, ${s.column} AS value FROM ${s.table}
       WHERE ${s.column} IS NOT NULL AND NOT starts_with(${s.column}, $1) LIMIT ${PER_RUN}`,
      [startOf(list[0]!.version, json)],
    );
    const changes = await Promise.all(
      rows.map(async (row) => {
        const was = String(row.value);
        try {
          const text = await unseal(deps.env, json ? (JSON.parse(was) as string) : was);
          const now = await seal(deps.env, text);
          return { key: row.key, was, now: json ? JSON.stringify(now) : now };
        } catch {
          unreadable += 1;
          return null;
        }
      }),
    );
    const good = changes.filter((x) => x !== null);
    if (!good.length) continue;
    // Only where nobody has changed it since it was read.
    const done = await deps.sql.query(
      `UPDATE ${s.table} t SET ${s.column} = n.now
       FROM (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(key text, was text, now text)) n
       WHERE t.${s.key} = n.key AND t.${s.column} = n.was RETURNING 1`,
      [JSON.stringify(good)],
    );
    resealed += done.length;
  }
  const waiting = await sealedWithOlder(deps.env, deps.sql);
  if (unreadable) throw new Error(`${unreadable} stored secrets cannot be read with any secret`);
  return { resealed, waiting };
}

/** How long one key signs for. The old one stays published for 30 days after. */
export const SIGNING_KEY_DAYS = 90;

/**
 * Daily: gives the key that signs tokens for apps an end date, after which Better Auth makes the
 * next one by itself. Apps read the keys from us and fetch them again when they meet a new one.
 */
export async function rotateSigningKeys({ sql }: { sql: Sql }) {
  const ending = await sql.query(
    `UPDATE jwks SET expires_at = greatest(created_at + make_interval(days => $1), now())
     WHERE expires_at IS NULL RETURNING id`,
    [SIGNING_KEY_DAYS],
  );
  const removed = await sql.query(
    `DELETE FROM jwks WHERE expires_at < now() - interval '60 days' RETURNING id`,
  );
  return { ending: ending.length, removed: removed.length };
}

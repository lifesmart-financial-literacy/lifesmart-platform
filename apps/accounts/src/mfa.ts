import { EMAIL_CODE_PATH } from "./sign-in-ways";
import { connect } from "./db";
import type { Env } from "./env";
import type { EffectivePermissions } from "./rbac";

/**
 * Strong sign-in policy (ENG-35).
 *
 * Who must have a second step: anyone whose access is administrative, meaning the Owner,
 * Admin and Leadership access levels (and the legacy admin flag), and anyone holding an
 * `accounts.users.*` or `api_keys.*` permission by any route (role, grant or override).
 * External people need one only when an organisation they belong to asks for it.
 *
 * What counts as strong: an authenticator app (TOTP, with backup codes) or at least one
 * passkey. Either satisfies the policy.
 *
 * Grace: 14 days from the first time the policy sees the person without a factor. After
 * that the account is "blocked": it can still sign in and reach /security to enrol, but
 * its roles and permissions are withheld everywhere (admin area, API keys, /api/session,
 * OIDC and Firebase claims) until it has a factor.
 */
export const MFA_GRACE_DAYS = 14;
/** How long a browser can skip the second step, for people whose role does not require one. */
export const TRUST_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

const STRONG_LEVELS = new Set(["owner", "admin", "leadership"]);
const STRONG_PERMISSION_PREFIXES = ["accounts.users.", "api_keys."];

export type MfaState = "not_required" | "compliant" | "grace" | "blocked";

export interface MfaStatus {
  required: boolean;
  state: MfaState;
  totp: boolean;
  passkeys: number;
  /** ISO time the grace period ends (grace and blocked only). */
  deadline: string | null;
  /** Whole days left in the grace period (grace only). */
  daysLeft: number | null;
}

/** Authentication method references (RFC 8176 values, plus "fed" for Google and Microsoft). */
export type Amr = string[];

export function amrForPath(path: string | undefined | null): Amr | null {
  const p = (path ?? "").toLowerCase();
  if (p.startsWith("/passkey/verify-authentication")) return ["hwk", "user", "mfa"];
  if (p.startsWith("/two-factor/verify-totp") || p.startsWith("/two-factor/verify-backup-code")) {
    return ["pwd", "otp", "mfa"];
  }
  if (p.startsWith("/sso/saml2/sp/acs")) return ["fed"];
  if (p.includes("/callback/") || p.startsWith("/sign-in/social")) return ["fed"];
  // Before the password rule, whose path is the start of this one.
  if (p.startsWith(EMAIL_CODE_PATH)) return ["otp"];
  if (p.startsWith("/sign-in/email") || p.startsWith("/sign-up/email")) return ["pwd"];
  return null;
}

export function isStrongAmr(amr: Amr | null | undefined): boolean {
  return Boolean(amr?.includes("mfa"));
}

/** acr value for a session: strong (second step or passkey) or basic. */
export const ACR_STRONG = "urn:lifesmart:acr:mfa";
export const ACR_BASIC = "urn:lifesmart:acr:basic";

export function authContextClaims(amr: Amr | null | undefined) {
  const list = amr?.length ? amr : [];
  return { amr: list, acr: isStrongAmr(list) ? ACR_STRONG : ACR_BASIC, mfa: isStrongAmr(list) };
}

export function mfaRequired(effective: EffectivePermissions): boolean {
  if (effective.principal !== "employee") return Boolean(effective.rules?.requireMfa);
  if (effective.owner || effective.protectedAdmin || effective.alwaysOwner) {
    return true;
  }
  if (effective.accessLevel && STRONG_LEVELS.has(effective.accessLevel)) return true;
  return effective.permissions.some((key) =>
    STRONG_PERMISSION_PREFIXES.some((prefix) => key.startsWith(prefix)),
  );
}

export function evaluateMfa(input: {
  required: boolean;
  totp: boolean;
  passkeys: number;
  graceStartedAt: Date | null;
  now?: Date;
}): MfaStatus {
  const now = input.now ?? new Date();
  const base = { required: input.required, totp: input.totp, passkeys: input.passkeys };
  if (!input.required) {
    return { ...base, state: "not_required", deadline: null, daysLeft: null };
  }
  if (input.totp || input.passkeys > 0) {
    return { ...base, state: "compliant", deadline: null, daysLeft: null };
  }
  const started = input.graceStartedAt ?? now;
  const deadline = new Date(started.getTime() + MFA_GRACE_DAYS * DAY_MS);
  if (now.getTime() >= deadline.getTime()) {
    return { ...base, state: "blocked", deadline: deadline.toISOString(), daysLeft: null };
  }
  return {
    ...base,
    state: "grace",
    deadline: deadline.toISOString(),
    daysLeft: Math.max(1, Math.ceil((deadline.getTime() - now.getTime()) / DAY_MS)),
  };
}

/** Roles and permissions withheld from a blocked account. Everything else is left alone. */
export function withholdWhenBlocked(
  effective: EffectivePermissions,
  status: MfaStatus,
): EffectivePermissions {
  if (status.state !== "blocked") return effective;
  return {
    ...effective,
    roleIds: [],
    roles: [],
    overrides: [],
    permissions: [],
    permissionsClaim: [],
    protectedAdmin: false,
    alwaysOwner: false,
    accessLevel: null,
    owner: false,
    entitlements: [],
  };
}

// ---------- store (grace start and how each session signed in)

export interface MfaStore {
  /** The moment the requirement first applied to this person. Written once, never moved. */
  graceStart(userId: string, now?: Date): Promise<Date>;
  getGraceStart(userId: string): Promise<Date | null>;
  recordSessionAuth(sessionId: string, userId: string, amr: Amr): Promise<void>;
  sessionAuth(sessionId: string): Promise<Amr | null>;
  /** The most recent sign-in for this person (used for tokens, which carry no session id). */
  latestAuth(userId: string): Promise<{ amr: Amr; at: Date } | null>;
}

type Row = Record<string, unknown>;

/**
 * The slice of Better Auth's context this file uses. Declared here (method syntax, so it is
 * bivariant) because the full AuthContext type differs per plugin set and will not unify.
 */
export interface AuthContext {
  adapter: {
    findOne<T>(args: Record<string, unknown>): Promise<T | null>;
    findMany<T>(args: Record<string, unknown>): Promise<T[]>;
    delete(args: Record<string, unknown>): Promise<unknown>;
    count(args: Record<string, unknown>): Promise<number>;
    deleteMany(args: Record<string, unknown>): Promise<number>;
    update<T>(args: Record<string, unknown>): Promise<T | null>;
  };
}

export function neonMfaStore(env: Pick<Env, "DATABASE_URL">): MfaStore {
  const sql = connect(env);
  return {
    async graceStart(userId, now = new Date()) {
      const started = await this.getGraceStart(userId);
      if (started) return started;
      await sql.query(
        `INSERT INTO mfa_grace (user_id, started_at) VALUES ($1, $2)
         ON CONFLICT (user_id) DO NOTHING`,
        [userId, now.toISOString()],
      );
      return (await this.getGraceStart(userId)) ?? now;
    },
    async getGraceStart(userId) {
      const rows = (await sql.query(`SELECT started_at FROM mfa_grace WHERE user_id = $1`, [
        userId,
      ])) as Row[];
      return rows[0] ? new Date(String(rows[0].started_at)) : null;
    },
    async recordSessionAuth(sessionId, userId, amr) {
      await sql.query(
        `INSERT INTO session_auth (session_id, user_id, amr) VALUES ($1, $2, $3)
         ON CONFLICT (session_id) DO UPDATE SET amr = EXCLUDED.amr`,
        [sessionId, userId, amr],
      );
    },
    async sessionAuth(sessionId) {
      const rows = (await sql.query(`SELECT amr FROM session_auth WHERE session_id = $1`, [
        sessionId,
      ])) as Row[];
      return rows[0] ? (rows[0].amr as string[]) : null;
    },
    async latestAuth(userId) {
      const rows = (await sql.query(
        `SELECT amr, created_at FROM session_auth WHERE user_id = $1
         ORDER BY created_at DESC LIMIT 1`,
        [userId],
      )) as Row[];
      return rows[0]
        ? { amr: rows[0].amr as string[], at: new Date(String(rows[0].created_at)) }
        : null;
    },
  };
}

export function memoryMfaStore(): MfaStore & {
  graces: Map<string, Date>;
  sessions: Map<string, { userId: string; amr: Amr; at: Date }>;
} {
  const graces = new Map<string, Date>();
  const sessions = new Map<string, { userId: string; amr: Amr; at: Date }>();
  let tick = 0;
  return {
    graces,
    sessions,
    async graceStart(userId, now = new Date()) {
      if (!graces.has(userId)) graces.set(userId, now);
      return graces.get(userId) as Date;
    },
    async getGraceStart(userId) {
      return graces.get(userId) ?? null;
    },
    async recordSessionAuth(sessionId, userId, amr) {
      // Monotonic times so "latest" is stable inside one millisecond.
      sessions.set(sessionId, { userId, amr, at: new Date(Date.now() + tick++) });
    },
    async sessionAuth(sessionId) {
      return sessions.get(sessionId)?.amr ?? null;
    },
    async latestAuth(userId) {
      const mine = [...sessions.values()]
        .filter((s) => s.userId === userId)
        .sort((a, b) => b.at.getTime() - a.at.getTime());
      return mine[0] ? { amr: mine[0].amr, at: mine[0].at } : null;
    },
  };
}

// ---------- factors (read through Better Auth's adapter, so Neon and tests behave alike)

export interface Factors {
  totp: boolean;
  passkeys: number;
}

export async function factorsFor(ctx: AuthContext, userId: string): Promise<Factors> {
  const [row, passkeys] = await Promise.all([
    ctx.adapter.findOne<{ twoFactorEnabled?: boolean | null }>({
      model: "user",
      where: [{ field: "id", value: userId }],
    }),
    ctx.adapter.count({ model: "passkey", where: [{ field: "userId", value: userId }] }),
  ]);
  return { totp: Boolean(row?.twoFactorEnabled), passkeys };
}

/** The one place a status is computed. Starts the grace clock the first time it is needed. */
export async function resolveMfa(
  deps: { ctx: AuthContext; mfa: MfaStore },
  userId: string,
  effective: EffectivePermissions,
  now = new Date(),
  /** When the caller asked for these alongside something else. */
  known?: Factors,
): Promise<MfaStatus> {
  const required = mfaRequired(effective);
  const factors = known ?? (await factorsFor(deps.ctx, userId));
  let graceStartedAt: Date | null = null;
  if (required && !factors.totp && factors.passkeys === 0) {
    graceStartedAt = await deps.mfa.graceStart(userId, now);
  }
  return evaluateMfa({ required, ...factors, graceStartedAt, now });
}

/** Would removing this factor leave a required person with no strong factor? */
export async function wouldLeaveWithout(
  ctx: AuthContext,
  userId: string,
  removing: { totp?: boolean; passkeyId?: string },
): Promise<boolean> {
  const factors = await factorsFor(ctx, userId);
  let passkeys = factors.passkeys;
  if (removing.passkeyId) {
    const target = await ctx.adapter.findOne<{ userId: string }>({
      model: "passkey",
      where: [{ field: "id", value: removing.passkeyId }],
    });
    if (target && target.userId === userId) passkeys -= 1;
  }
  const totp = removing.totp ? false : factors.totp;
  return !totp && passkeys <= 0;
}

interface TrustedDevice {
  id: string;
  identifier: string;
  expiresAt: Date | string;
}
/** Browsers that skip the second step. Better Auth keeps them as short-lived verification rows. */
export async function trustedDevices(ctx: AuthContext, userId: string): Promise<TrustedDevice[]> {
  const rows = await ctx.adapter.findMany<TrustedDevice>({
    model: "verification",
    where: [{ field: "value", value: userId }],
  });
  return rows.filter(
    (r) => r.identifier.startsWith("trust-device-") && new Date(r.expiresAt).getTime() > Date.now(),
  );
}
export async function forgetTrustedDevices(ctx: AuthContext, userId: string): Promise<number> {
  const rows = await trustedDevices(ctx, userId);
  for (const row of rows) {
    await ctx.adapter.delete({ model: "verification", where: [{ field: "id", value: row.id }] });
  }
  return rows.length;
}

/** Support-assisted recovery: forget every factor and sign the person out everywhere. */
export async function resetFactors(ctx: AuthContext, userId: string) {
  const before = await factorsFor(ctx, userId);
  await ctx.adapter.deleteMany({ model: "twoFactor", where: [{ field: "userId", value: userId }] });
  await ctx.adapter.deleteMany({ model: "passkey", where: [{ field: "userId", value: userId }] });
  await ctx.adapter.update({
    model: "user",
    where: [{ field: "id", value: userId }],
    update: { twoFactorEnabled: false },
  });
  await forgetTrustedDevices(ctx, userId);
  await ctx.adapter.deleteMany({ model: "session", where: [{ field: "userId", value: userId }] });
  return before;
}

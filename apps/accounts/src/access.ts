import { neon } from "@neondatabase/serverless";
import type { EmailTemplate } from "./email";
import type { Env } from "./env";
import type { EmployeeType, StaffProfile } from "./staff";
import { parseEmployeeType } from "./staff";

// Who may create a LifeSmart account, invitations, allowed domains and the admin audit log.
// Enforced inside Better Auth (databaseHooks.user.create.before in auth.ts), so every way of
// creating an account (email sign-up, first Google sign-in) goes through signupDecision().

export type SignupMode = "invite" | "open";

/** SIGNUP_MODE var. Anything other than "open" (including unset) means invite-only. */
export function signupMode(env: Env): SignupMode {
  return env.SIGNUP_MODE?.trim().toLowerCase() === "open" ? "open" : "invite";
}

export const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Header the invite page sends with POST /api/auth/sign-up/email. */
export const INVITE_HEADER = "x-lifesmart-invite";

export interface Invite {
  id: string;
  email: string;
  name: string | null;
  invitedBy: string | null;
  jobTitle: string | null;
  employeeType: EmployeeType | null;
  createdAt: Date;
  sentAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}

export interface EmailLog {
  id: string;
  toEmail: string;
  fromEmail: string | null;
  subject: string;
  template: EmailTemplate | string;
  resendId: string | null;
  messageId: string | null;
  status: string;
  error: string | null;
  meta: Record<string, unknown> | null;
  sentAt: Date;
  updatedAt: Date;
}

export interface EmailLogInput {
  toEmail: string;
  fromEmail?: string | null;
  subject: string;
  template: EmailTemplate | string;
  resendId?: string | null;
  messageId?: string | null;
  status: string;
  error?: string | null;
  meta?: Record<string, unknown> | null;
  sentAt?: Date;
}

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

export function inviteStatus(invite: Invite, now = Date.now()): InviteStatus {
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt.getTime() <= now) return "expired";
  return "pending";
}

export interface AllowedDomain {
  domain: string;
  note: string | null;
  createdAt: Date;
}

export interface AuditEntry {
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target?: string | null;
  detail?: Record<string, unknown> | null;
  ip?: string | null;
}

export interface LinkedApp {
  id: string;
  name: string;
  kind: "oidc" | "firebase";
}

export interface AccessStore {
  createInvite(input: {
    email: string;
    name: string | null;
    invitedBy: string | null;
    tokenHash: string;
    expiresAt: Date;
    jobTitle?: string | null;
    employeeType?: EmployeeType | null;
  }): Promise<Invite>;
  /** New link (token) and expiry for a pending/expired invite. */
  refreshInvite(id: string, tokenHash: string, expiresAt: Date): Promise<Invite | null>;
  revokeInvite(id: string): Promise<Invite | null>;
  getInvite(id: string): Promise<Invite | null>;
  findInviteByTokenHash(tokenHash: string): Promise<Invite | null>;
  /** Pending (not accepted, revoked or expired) invite for this email, newest first. */
  findPendingInviteByEmail(email: string): Promise<Invite | null>;
  acceptInvites(email: string, userId: string): Promise<void>;
  listInvites(limit?: number): Promise<Invite[]>;
  listDomains(): Promise<AllowedDomain[]>;
  addDomain(domain: string, note: string | null, createdBy: string | null): Promise<void>;
  removeDomain(domain: string): Promise<boolean>;
  isDomainAllowed(domain: string): Promise<boolean>;
  audit(entry: AuditEntry): Promise<void>;
  listAudit(limit?: number): Promise<(AuditEntry & { createdAt: Date })[]>;
  countRecentActions(actorId: string, seconds: number): Promise<number>;
  /** Apps this person has signed in to (OIDC clients with tokens, Firebase projects linked). */
  linkedApps(userId: string): Promise<LinkedApp[]>;
  recordEmail(input: EmailLogInput): Promise<EmailLog>;
  listEmails(limit?: number): Promise<EmailLog[]>;
  getEmail(id: string): Promise<EmailLog | null>;
  updateEmailStatus(
    resendId: string,
    status: string,
    extra?: { messageId?: string | null; error?: string | null },
  ): Promise<EmailLog | null>;
  getStaffProfile(userId: string): Promise<StaffProfile>;
  getStaffProfiles(userIds: string[]): Promise<Map<string, StaffProfile>>;
  setStaffProfile(userId: string, profile: StaffProfile): Promise<void>;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailDomain(email: string): string {
  return normalizeEmail(email).split("@").pop() ?? "";
}

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export function normalizeDomain(domain: string): string | null {
  const d = domain.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN_RE.test(d) ? d : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim()) && email.length <= 254;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newInviteToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashInviteToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return b64url(new Uint8Array(digest));
}

/** A pending invite for this link token, or null (unknown, used, revoked or expired). */
export async function inviteForToken(store: AccessStore, token: string): Promise<Invite | null> {
  if (!token || token.length > 200) return null;
  const invite = await store.findInviteByTokenHash(await hashInviteToken(token));
  return invite && inviteStatus(invite) === "pending" ? invite : null;
}

export type SignupDecision =
  | { ok: true; reason: "open" | "invite" | "domain" | "legacy"; emailVerified?: boolean }
  | { ok: false; code: "INVITE_REQUIRED" | "INVITE_INVALID" };

/**
 * May a new account be created for `email`? `path` is the Better Auth route creating it.
 * - "/sign-in/email": a legacy Home (Firebase) user proved their password: always allowed.
 * - An invite link token (email sign-up) must match the email; it also proves the email.
 * - "/callback/*" (Google etc.; the provider verified the email): a pending invite for the email.
 * - Any route: the email's domain is allow-listed, or SIGNUP_MODE is "open".
 */
export async function signupDecision(
  store: AccessStore,
  env: Env,
  input: { email: string; path?: string; inviteToken?: string | null },
): Promise<SignupDecision> {
  const email = normalizeEmail(input.email);
  const path = input.path ?? "";
  if (path === "/sign-in/email") return { ok: true, reason: "legacy" };
  if (input.inviteToken) {
    const invite = await inviteForToken(store, input.inviteToken);
    if (invite && invite.email === email) return { ok: true, reason: "invite", emailVerified: true };
    if (signupMode(env) !== "open") return { ok: false, code: "INVITE_INVALID" };
  }
  if (signupMode(env) === "open") return { ok: true, reason: "open" };
  if (path.startsWith("/callback/") && (await store.findPendingInviteByEmail(email))) {
    return { ok: true, reason: "invite" };
  }
  if (await store.isDomainAllowed(emailDomain(email))) return { ok: true, reason: "domain" };
  return { ok: false, code: "INVITE_REQUIRED" };
}

/** The branded invitation email (also used by scripts/sso-admin.mjs). */
export function inviteMail(_env: Env, opts: { to: string; name: string | null; inviter: string; url: string }) {
  const days = Math.round(INVITE_TTL_SECONDS / 86400);
  return {
    to: opts.to,
    subject: "You're invited to LifeSmart",
    heading: opts.name ? `${opts.name}, you're invited to LifeSmart` : "You're invited to LifeSmart",
    body: `${opts.inviter} has invited you to create a LifeSmart account: one sign-in for every LifeSmart tool. The link below works for ${days} days.`,
    action: { label: "Set up your account", url: opts.url },
    template: "invite" as const,
  };
}

export function inviteUrl(env: Env, token: string): string {
  const url = new URL("/invite", env.ACCOUNTS_URL);
  url.searchParams.set("token", token);
  return url.toString();
}

/** Friendly names for Firebase projects behind the custom-token bridge. */
const FIREBASE_APPS: Record<string, string> = {
  "lifesmart-home": "LifeSmart Home",
  "lifesmart-investing-tool": "Financial Quiz",
  "lifesmart-investing-staging": "Financial Quiz (staging)",
};

type Row = Record<string, unknown>;
const d = (v: unknown) => (v ? new Date(v as string) : null);
function toInvite(r: Row): Invite {
  const typ = parseEmployeeType(r.employee_type);
  return {
    id: r.id as string,
    email: r.email as string,
    name: (r.name as string) ?? null,
    invitedBy: (r.invited_by as string) ?? null,
    jobTitle: (r.job_title as string) ?? null,
    employeeType: typ === undefined ? null : typ,
    createdAt: d(r.created_at)!,
    sentAt: d(r.sent_at)!,
    expiresAt: d(r.expires_at)!,
    acceptedAt: d(r.accepted_at),
    revokedAt: d(r.revoked_at),
  };
}

function toEmailLog(r: Row): EmailLog {
  return {
    id: r.id as string,
    toEmail: r.to_email as string,
    fromEmail: (r.from_email as string) ?? null,
    subject: r.subject as string,
    template: r.template as string,
    resendId: (r.resend_id as string) ?? null,
    messageId: (r.message_id as string) ?? null,
    status: r.status as string,
    error: (r.error as string) ?? null,
    meta: (r.meta as Record<string, unknown>) ?? null,
    sentAt: d(r.sent_at)!,
    updatedAt: d(r.updated_at)!,
  };
}

export function neonAccessStore(env: Env): AccessStore {
  const sql = neon(env.DATABASE_URL);
  const one = async (q: string, p: unknown[]) => {
    const rows = (await sql.query(q, p)) as Row[];
    return rows[0] ? toInvite(rows[0]) : null;
  };
  return {
    async createInvite(i) {
      // One live invite per email: older pending ones stop working.
      await sql.query(
        `UPDATE invite SET revoked_at = now() WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [i.email],
      );
      return (await one(
        `INSERT INTO invite (id, email, name, token_hash, invited_by, expires_at, job_title, employee_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          crypto.randomUUID(),
          i.email,
          i.name,
          i.tokenHash,
          i.invitedBy,
          i.expiresAt.toISOString(),
          i.jobTitle ?? null,
          i.employeeType ?? null,
        ],
      ))!;
    },
    refreshInvite: (id, tokenHash, expiresAt) =>
      one(
        `UPDATE invite SET token_hash = $2, expires_at = $3, sent_at = now()
         WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [id, tokenHash, expiresAt.toISOString()],
      ),
    revokeInvite: (id) =>
      one(
        `UPDATE invite SET revoked_at = now() WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [id],
      ),
    getInvite: (id) => one(`SELECT * FROM invite WHERE id = $1`, [id]),
    findInviteByTokenHash: (h) => one(`SELECT * FROM invite WHERE token_hash = $1`, [h]),
    findPendingInviteByEmail: (email) =>
      one(
        `SELECT * FROM invite WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL
         AND expires_at > now() ORDER BY created_at DESC LIMIT 1`,
        [email],
      ),
    async acceptInvites(email, userId) {
      await sql.query(
        `WITH accepted AS (
           UPDATE invite SET accepted_at = now(), accepted_user_id = $2
           WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL
           RETURNING job_title, employee_type, created_at
         )
         UPDATE "user" u SET
           job_title = COALESCE(
             (SELECT job_title FROM accepted WHERE job_title IS NOT NULL ORDER BY created_at DESC LIMIT 1),
             u.job_title
           ),
           employee_type = COALESCE(
             (SELECT employee_type FROM accepted WHERE employee_type IS NOT NULL ORDER BY created_at DESC LIMIT 1),
             u.employee_type
           )
         WHERE u.id = $2`,
        [email, userId],
      );
    },
    async listInvites(limit = 200) {
      const rows = (await sql.query(`SELECT * FROM invite ORDER BY created_at DESC LIMIT $1`, [
        limit,
      ])) as Row[];
      return rows.map(toInvite);
    },
    async listDomains() {
      const rows = (await sql.query(
        `SELECT domain, note, created_at FROM allowed_domain ORDER BY domain`,
        [],
      )) as Row[];
      return rows.map((r) => ({
        domain: r.domain as string,
        note: (r.note as string) ?? null,
        createdAt: d(r.created_at)!,
      }));
    },
    async addDomain(domain, note, createdBy) {
      await sql.query(
        `INSERT INTO allowed_domain (domain, note, created_by) VALUES ($1, $2, $3)
         ON CONFLICT (domain) DO UPDATE SET note = EXCLUDED.note`,
        [domain, note, createdBy],
      );
    },
    async removeDomain(domain) {
      const rows = (await sql.query(
        `DELETE FROM allowed_domain WHERE domain = $1 RETURNING domain`,
        [domain],
      )) as Row[];
      return rows.length > 0;
    },
    async isDomainAllowed(domain) {
      if (!domain) return false;
      const rows = (await sql.query(`SELECT 1 FROM allowed_domain WHERE domain = $1`, [
        domain,
      ])) as Row[];
      return rows.length > 0;
    },
    async audit(e) {
      await sql.query(
        `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, ip)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          crypto.randomUUID(),
          e.actorId,
          e.actorEmail,
          e.action,
          e.target ?? null,
          e.detail ? JSON.stringify(e.detail) : null,
          e.ip ?? null,
        ],
      );
    },
    async listAudit(limit = 100) {
      const rows = (await sql.query(
        `SELECT * FROM audit_log ORDER BY created_at DESC LIMIT $1`,
        [limit],
      )) as Row[];
      return rows.map((r) => ({
        actorId: (r.actor_id as string) ?? null,
        actorEmail: (r.actor_email as string) ?? null,
        action: r.action as string,
        target: (r.target as string) ?? null,
        detail: (r.detail as Record<string, unknown>) ?? null,
        ip: (r.ip as string) ?? null,
        createdAt: d(r.created_at)!,
      }));
    },
    async countRecentActions(actorId, seconds) {
      const rows = (await sql.query(
        `SELECT count(*)::int AS n FROM audit_log
         WHERE actor_id = $1 AND created_at > now() - make_interval(secs => $2)`,
        [actorId, seconds],
      )) as { n: number }[];
      return rows[0]?.n ?? 0;
    },
    async linkedApps(userId) {
      const oidc = (await sql.query(
        `SELECT DISTINCT c.client_id, c.name FROM oauth_client c
         WHERE c.client_id IN (
           SELECT client_id FROM oauth_refresh_token WHERE user_id = $1
           UNION SELECT client_id FROM oauth_access_token WHERE user_id = $1)
         ORDER BY c.name`,
        [userId],
      ).catch(() => [])) as Row[];
      const fb = (await sql.query(
        `SELECT project_id FROM firebase_link WHERE user_id = $1 ORDER BY project_id`,
        [userId],
      )) as Row[];
      return [
        ...oidc.map((r) => ({ id: r.client_id as string, name: r.name as string, kind: "oidc" as const })),
        ...fb.map((r) => ({
          id: r.project_id as string,
          name: FIREBASE_APPS[r.project_id as string] ?? (r.project_id as string),
          kind: "firebase" as const,
        })),
      ];
    },
    async recordEmail(input) {
      const id = crypto.randomUUID();
      const sentAt = (input.sentAt ?? new Date()).toISOString();
      const rows = (await sql.query(
        `INSERT INTO email_log (id, to_email, from_email, subject, template, resend_id, message_id, status, error, meta, sent_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
         ON CONFLICT (resend_id) DO UPDATE SET status = EXCLUDED.status, message_id = COALESCE(EXCLUDED.message_id, email_log.message_id), updated_at = now()
         RETURNING *`,
        [
          id,
          input.toEmail,
          input.fromEmail ?? null,
          input.subject,
          input.template,
          input.resendId ?? null,
          input.messageId ?? null,
          input.status,
          input.error ?? null,
          input.meta ? JSON.stringify(input.meta) : null,
          sentAt,
        ],
      )) as Row[];
      return toEmailLog(rows[0]!);
    },
    async listEmails(limit = 200) {
      const rows = (await sql.query(`SELECT * FROM email_log ORDER BY sent_at DESC LIMIT $1`, [
        limit,
      ])) as Row[];
      return rows.map(toEmailLog);
    },
    async getEmail(id) {
      const rows = (await sql.query(`SELECT * FROM email_log WHERE id = $1 OR resend_id = $1`, [
        id,
      ])) as Row[];
      return rows[0] ? toEmailLog(rows[0]) : null;
    },
    async updateEmailStatus(resendId, status, extra) {
      const rows = (await sql.query(
        `UPDATE email_log SET status = $2, message_id = COALESCE($3, message_id), error = COALESCE($4, error), updated_at = now()
         WHERE resend_id = $1 RETURNING *`,
        [resendId, status, extra?.messageId ?? null, extra?.error ?? null],
      )) as Row[];
      return rows[0] ? toEmailLog(rows[0]) : null;
    },
    async getStaffProfile(userId) {
      const map = await this.getStaffProfiles([userId]);
      return map.get(userId) ?? { jobTitle: null, employeeType: null };
    },
    async getStaffProfiles(userIds) {
      const out = new Map<string, StaffProfile>();
      if (!userIds.length) return out;
      const placeholders = userIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = (await sql.query(
        `SELECT id, job_title, employee_type FROM "user" WHERE id IN (${placeholders})`,
        userIds,
      )) as Row[];
      for (const r of rows) {
        const typ = parseEmployeeType(r.employee_type);
        out.set(r.id as string, {
          jobTitle: (r.job_title as string) ?? null,
          employeeType: typ === undefined ? null : typ,
        });
      }
      return out;
    },
    async setStaffProfile(userId, profile) {
      await sql.query(`UPDATE "user" SET job_title = $2, employee_type = $3 WHERE id = $1`, [
        userId,
        profile.jobTitle,
        profile.employeeType,
      ]);
    },
  };
}

/** In-memory store for tests. */
export function memoryAccessStore() {
  const invites: (Invite & { tokenHash: string; acceptedUserId?: string })[] = [];
  const domains = new Map<string, AllowedDomain>();
  const auditRows: (AuditEntry & { createdAt: Date })[] = [];
  const firebaseApps = new Map<string, LinkedApp[]>();
  const emails: EmailLog[] = [];
  const staff = new Map<string, StaffProfile>();
  const pending = (i: Invite) => inviteStatus(i) === "pending";
  const store: AccessStore & {
    invites: typeof invites;
    auditRows: typeof auditRows;
    firebaseApps: typeof firebaseApps;
    emails: typeof emails;
    staff: typeof staff;
  } = {
    invites,
    auditRows,
    firebaseApps,
    emails,
    staff,
    async createInvite(i) {
      for (const old of invites) if (old.email === i.email && pending(old)) old.revokedAt = new Date();
      const invite = {
        id: crypto.randomUUID(),
        email: i.email,
        name: i.name,
        invitedBy: i.invitedBy,
        jobTitle: i.jobTitle ?? null,
        employeeType: i.employeeType ?? null,
        tokenHash: i.tokenHash,
        createdAt: new Date(),
        sentAt: new Date(),
        expiresAt: i.expiresAt,
        acceptedAt: null,
        revokedAt: null,
      };
      invites.push(invite);
      return { ...invite };
    },
    async refreshInvite(id, tokenHash, expiresAt) {
      const i = invites.find((x) => x.id === id && !x.acceptedAt && !x.revokedAt);
      if (!i) return null;
      Object.assign(i, { tokenHash, expiresAt, sentAt: new Date() });
      return { ...i };
    },
    async revokeInvite(id) {
      const i = invites.find((x) => x.id === id && !x.acceptedAt && !x.revokedAt);
      if (!i) return null;
      i.revokedAt = new Date();
      return { ...i };
    },
    async getInvite(id) {
      return invites.find((x) => x.id === id) ?? null;
    },
    async findInviteByTokenHash(h) {
      return invites.find((x) => x.tokenHash === h) ?? null;
    },
    async findPendingInviteByEmail(email) {
      return [...invites].reverse().find((x) => x.email === email && pending(x)) ?? null;
    },
    async acceptInvites(email, userId) {
      let applied: StaffProfile | null = null;
      for (const i of invites)
        if (i.email === email && !i.acceptedAt && !i.revokedAt) {
          i.acceptedAt = new Date();
          i.acceptedUserId = userId;
          if (i.jobTitle || i.employeeType) applied = { jobTitle: i.jobTitle, employeeType: i.employeeType };
        }
      if (applied) {
        const prev = staff.get(userId) ?? { jobTitle: null, employeeType: null };
        staff.set(userId, {
          jobTitle: applied.jobTitle ?? prev.jobTitle,
          employeeType: applied.employeeType ?? prev.employeeType,
        });
      }
    },
    async listInvites() {
      return [...invites].reverse();
    },
    async listDomains() {
      return [...domains.values()];
    },
    async addDomain(domain, note) {
      domains.set(domain, { domain, note, createdAt: new Date() });
    },
    async removeDomain(domain) {
      return domains.delete(domain);
    },
    async isDomainAllowed(domain) {
      return domains.has(domain);
    },
    async audit(e) {
      auditRows.push({ ...e, createdAt: new Date() });
    },
    async listAudit() {
      return [...auditRows].reverse();
    },
    async countRecentActions(actorId, seconds) {
      const since = Date.now() - seconds * 1000;
      return auditRows.filter((r) => r.actorId === actorId && r.createdAt.getTime() > since).length;
    },
    async linkedApps(userId) {
      return firebaseApps.get(userId) ?? [];
    },
    async recordEmail(input) {
      const now = input.sentAt ?? new Date();
      const existing = input.resendId ? emails.find((e) => e.resendId === input.resendId) : undefined;
      if (existing) {
        existing.status = input.status;
        if (input.messageId) existing.messageId = input.messageId;
        existing.updatedAt = new Date();
        return { ...existing };
      }
      const row: EmailLog = {
        id: crypto.randomUUID(),
        toEmail: input.toEmail,
        fromEmail: input.fromEmail ?? null,
        subject: input.subject,
        template: input.template,
        resendId: input.resendId ?? null,
        messageId: input.messageId ?? null,
        status: input.status,
        error: input.error ?? null,
        meta: input.meta ?? null,
        sentAt: now,
        updatedAt: now,
      };
      emails.push(row);
      return { ...row };
    },
    async listEmails() {
      return [...emails].reverse();
    },
    async getEmail(id) {
      return emails.find((e) => e.id === id || e.resendId === id) ?? null;
    },
    async updateEmailStatus(resendId, status, extra) {
      const row = emails.find((e) => e.resendId === resendId);
      if (!row) return null;
      row.status = status;
      if (extra?.messageId) row.messageId = extra.messageId;
      if (extra?.error) row.error = extra.error;
      row.updatedAt = new Date();
      return { ...row };
    },
    async getStaffProfile(userId) {
      return staff.get(userId) ?? { jobTitle: null, employeeType: null };
    },
    async getStaffProfiles(userIds) {
      const out = new Map<string, StaffProfile>();
      for (const id of userIds) out.set(id, staff.get(id) ?? { jobTitle: null, employeeType: null });
      return out;
    },
    async setStaffProfile(userId, profile) {
      staff.set(userId, { ...profile });
    },
  };
  return store;
}

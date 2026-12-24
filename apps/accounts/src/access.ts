import { type Brand, loadBrand } from "./orgs/brand";
import type { Wording } from "./email-wording";
import { wordedMail } from "./email-wording";
import type { Sql } from "./db";
import { connect } from "./db";
import { copiedTo } from "./governance/audit-chain";
import { currentRequestId } from "./observability";
import type { EmailTemplate } from "./email";
import type { LauncherClientRecord } from "./apps";
import type { Env } from "./env";
import type { EffectivePermissions, RoleRecord, RbacError } from "./rbac";
import type { PermissionOverride } from "../../../packages/permissions/src/index";
import type { EmployeeType, StaffProfile } from "./staff";
import { EMPTY_STAFF_PROFILE, parseEmployeeType, parseThemePreference } from "./staff";
import {
  DEFAULT_ONBOARDING_SETTINGS,
  parseResourceLinks,
  type OnboardingProgress,
  type OnboardingSettings,
  type ResourceLink,
} from "./onboarding";
import {
  PERMISSION_KEYS,
  SYSTEM_ROLE_IDS,
  SYSTEM_ROLES,
  isAccessLevelId,
} from "../../../packages/permissions/src/index";
import {
  applyAcceptedOrgInvites,
  joinsCustomerByDomain,
  memoryOrgStore,
  provisionDomainOrganisation,
  sqlOrgStore,
  type OrgApi,
  type OrgRole,
} from "./orgs";
import {
  auditRowMatches,
  decodeLogCursor,
  emailRowMatches,
  pageRows,
  clampRetentionDays,
  DEFAULT_AUDIT_RETENTION_DAYS,
  DEFAULT_EMAIL_RETENTION_DAYS,
  type AuditListFilter,
  type AuditRow,
  type EmailListFilter,
  type LogSettings,
} from "./log-query";

export type { AuditRow };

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
  roleIds?: string[];
  invitedBy: string | null;
  jobTitle: string | null;
  employeeType: EmployeeType | null;
  createdAt: Date;
  sentAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  lastRemindedAt: Date | null;
  organisationId: string | null;
  orgRole: OrgRole | null;
  principal: "employee" | "external";
}

export interface AcceptedInviteSummary {
  id: string;
  email: string;
  name: string | null;
  invitedBy: string | null;
  roleIds: string[];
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

/** Default page size for admin invite, email and audit lists. */
export const ADMIN_LIST_PAGE = 50;

export type ListCursor = { at: Date; id: string };

export function encodeListCursor(at: Date, id: string): string {
  return `${at.toISOString()}_${id}`;
}

export function decodeListCursor(raw?: string | null): ListCursor | null {
  if (!raw) return null;
  const i = raw.lastIndexOf("_");
  if (i <= 0) return null;
  const at = new Date(raw.slice(0, i));
  const id = raw.slice(i + 1);
  if (!id || Number.isNaN(at.getTime())) return null;
  return { at, id };
}

function afterCursor<T>(
  rows: T[],
  cursor: ListCursor | null,
  atOf: (row: T) => Date,
  idOf: (row: T) => string,
): T[] {
  if (!cursor) return rows;
  const t = cursor.at.getTime();
  return rows.filter((row) => {
    const at = atOf(row).getTime();
    if (at < t) return true;
    if (at > t) return false;
    return idOf(row) < cursor.id;
  });
}

export interface AllowedDomain {
  domain: string;
  note: string | null;
  createdAt: Date;
}

export interface AuditEntry {
  id?: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target?: string | null;
  detail?: Record<string, unknown> | null;
  ip?: string | null;
  requestId?: string | null;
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
    roleIds?: string[];
    organisationId?: string | null;
    orgRole?: OrgRole | null;
    principal?: "employee" | "external";
  }): Promise<Invite>;
  /** New link (token) and expiry for a pending/expired invite. */
  refreshInvite(id: string, tokenHash: string, expiresAt: Date): Promise<Invite | null>;
  revokeInvite(id: string): Promise<Invite | null>;
  getInvite(id: string): Promise<Invite | null>;
  findInviteByTokenHash(tokenHash: string): Promise<Invite | null>;
  /** Pending (not accepted, revoked or expired) invite for this email, newest first. */
  findPendingInviteByEmail(email: string): Promise<Invite | null>;
  /** Mark matching invites accepted; returns the invites that were accepted. */
  acceptInvites(
    email: string,
    userId: string,
    /** Only this one. Left out: every open invitation for the address (new accounts). */
    inviteId?: string,
  ): Promise<AcceptedInviteSummary[]>;
  listInvites(limit?: number, cursor?: string, q?: string): Promise<Invite[]>;
  countPendingInvites(): Promise<number>;
  markInviteReminded(id: string, when?: Date): Promise<Invite | null>;
  getOnboardingSettings(): Promise<OnboardingSettings>;
  updateOnboardingSettings(
    patch: Partial<OnboardingSettings>,
    updatedBy: string | null,
  ): Promise<OnboardingSettings>;
  markReminderSweep(when?: Date): Promise<void>;
  getOnboardingProgress(userId: string): Promise<OnboardingProgress>;
  setOnboardingProgress(
    userId: string,
    patch: Partial<Omit<OnboardingProgress, "userId" | "updatedAt">>,
  ): Promise<OnboardingProgress>;
  /** Emails of people who should hear about invite acceptances (admins). */
  listAdminEmails(): Promise<string[]>;
  listDomains(): Promise<AllowedDomain[]>;
  addDomain(domain: string, note: string | null, createdBy: string | null): Promise<void>;
  removeDomain(domain: string): Promise<boolean>;
  isDomainAllowed(domain: string): Promise<boolean>;
  audit(entry: AuditEntry): Promise<void>;
  listAudit(limit?: number, cursor?: string): Promise<AuditRow[]>;
  listAuditPage(filter: AuditListFilter): Promise<{ rows: AuditRow[]; nextCursor: string | null }>;
  countRecentActions(actorId: string, seconds: number): Promise<number>;
  /** Apps this person has signed in to (OIDC clients with tokens, Firebase projects linked). */
  linkedApps(userId: string): Promise<LinkedApp[]>;
  /** SSO clients that can appear as launcher tiles (name, icon, uri, metadata). */
  listLauncherClients(): Promise<LauncherClientRecord[]>;
  recordEmail(input: EmailLogInput): Promise<EmailLog>;
  listEmails(limit?: number, cursor?: string): Promise<EmailLog[]>;
  listEmailsPage(filter: EmailListFilter): Promise<{
    rows: EmailLog[];
    nextCursor: string | null;
  }>;
  getEmail(id: string): Promise<EmailLog | null>;
  getLogSettings(): Promise<LogSettings>;
  setLogSettings(
    patch: { auditRetentionDays?: number; emailRetentionDays?: number },
    updatedBy: string | null,
  ): Promise<LogSettings>;
  /** Staff's own version of an email, if there is one. The organisation's beats the general one. */
  emailWording?(id: string, organisationId: string | null): Promise<Wording | null>;
  isSuppressed?(email: string): Promise<boolean>;
  /** Name, logo, colour and reply address for an organisation's emails. */
  orgBrand?(organisationId: string): Promise<Brand | null>;
  purgeExpiredLogs(): Promise<{ audit: number; emails: number }>;
  updateEmailStatus(
    resendId: string,
    status: string,
    extra?: { messageId?: string | null; error?: string | null },
  ): Promise<EmailLog | null>;
  listDirectoryUsers?(opts: {
    q: string;
    offset: number;
    limit: number;
    status?: "all" | "active" | "disabled";
    role?: string;
    organisation?: string;
    employeeType?: string;
    unconfirmed?: boolean;
    /** Staff who can sign in but have not been given an access level. */
    withoutLevel?: boolean;
    /** "-" in front: highest, latest or last in the alphabet first. */
    sort?: string;
    tag?: string;
  }): Promise<{
    users: {
      id: string;
      email: string;
      name: string;
      role: string | null;
      banned: boolean;
      emailVerified: boolean;
      jobTitle: string | null;
      employeeType: string | null;
      organisation?: string | null;
      createdAt: Date;
      lastActiveAt?: Date | null;
    }[];
    total: number;
  } | null>;
  getStaffProfile(userId: string): Promise<StaffProfile>;
  getStaffProfiles(userIds: string[]): Promise<Map<string, StaffProfile>>;
  setStaffProfile(userId: string, profile: StaffProfile): Promise<void>;
  ensureSystemRoles(): Promise<void>;
  listRoles(opts?: { sync?: boolean }): Promise<RoleRecord[]>;
  getRole(id: string): Promise<RoleRecord | null>;
  createRole(input: {
    name: string;
    description: string | null;
    permissions: string[];
  }): Promise<RoleRecord | RbacError>;
  updateRole(
    id: string,
    input: { name?: string; description?: string | null; permissions?: string[] },
  ): Promise<RoleRecord | RbacError | null>;
  deleteRole(id: string): Promise<RbacError | true>;
  getUserRoleIds(userId: string): Promise<string[]>;
  getUsersRoleIds(userIds: string[]): Promise<Map<string, string[]>>;
  setUserRoleIds(userId: string, roleIds: string[]): Promise<void>;
  getInviteRoleIds(inviteId: string): Promise<string[]>;
  getInvitesRoleIds(inviteIds: string[]): Promise<Map<string, string[]>>;
  setInviteRoleIds(inviteId: string, roleIds: string[]): Promise<void>;
  listOverrides(userId: string): Promise<(PermissionOverride & { id: string })[]>;
  listOverridesForUsers(
    userIds: string[],
  ): Promise<Map<string, (PermissionOverride & { id: string })[]>>;
  setOverride(
    userId: string,
    input: { permission: string; effect: "grant" | "deny"; reason: string | null },
  ): Promise<void>;
  deleteOverride(userId: string, permission: string): Promise<boolean>;
  effectivePermissions(
    userId: string,
    opts?: { email?: string | null; legacyAdmin?: boolean },
  ): Promise<EffectivePermissions>;
  countAdmins(): Promise<number>;
  countOwners(): Promise<number>;
  /**
   * Ensure always-owner emails get Owner, and @lifesmartfinance.com sign-ups
   * without invite roles get the domain default (Staff). Idempotent.
   */
  applyAccessDefaults(userId: string, email: string): Promise<void>;
  /** Email stored for this account, when the store knows it. */
  emailForUser(userId: string): Promise<string | null>;
  /**
   * When the email's domain belongs to an organisation with domain sign-up,
   * make the new account external and a member. No-op for employees.
   */
  /** `confirmed`: they have proved the address is theirs. */
  provisionDomainOrganisation(userId: string, email: string, confirmed: boolean): Promise<void>;
  /** Existing external accounts pick up a pending organisation invite on sign-in. */
  orgs: OrgApi;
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
  | {
      ok: true;
      reason: "open" | "invite" | "domain" | "legacy" | "org-domain";
      emailVerified?: boolean;
    }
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
    if (invite && invite.email === email)
      return { ok: true, reason: "invite", emailVerified: true };
    if (signupMode(env) !== "open") return { ok: false, code: "INVITE_INVALID" };
  }
  const org = await store.orgs.findSignupDomain(emailDomain(email));
  if (org && org.status === "active" && org.signupPolicy === "domain") {
    return { ok: true, reason: "org-domain" };
  }
  if (signupMode(env) === "open") return { ok: true, reason: "open" };
  if (path.startsWith("/callback/") && (await store.findPendingInviteByEmail(email))) {
    return { ok: true, reason: "invite" };
  }
  // A domain attached to an organisation is not a staff allowlist, even if it
  // is still listed in allowed_domain.
  if (org) return { ok: false, code: "INVITE_REQUIRED" };
  if (await store.isDomainAllowed(emailDomain(email))) return { ok: true, reason: "domain" };
  return { ok: false, code: "INVITE_REQUIRED" };
}

/** The branded invitation email (also used by scripts/sso-admin.mjs). */
export function inviteMail(
  _env: Env,
  opts: {
    to: string;
    name: string | null;
    inviter: string;
    url: string;
    days?: number;
    organisation?: { id: string; name: string } | null;
  },
) {
  const days = Math.max(1, Math.round(opts.days ?? INVITE_TTL_SECONDS / 86400));
  return wordedMail("invite", {
    to: opts.to,
    url: opts.url,
    organisationId: opts.organisation?.id,
    vars: {
      place: opts.organisation?.name ?? "LifeSmart",
      greeting: opts.name ? `${opts.name}, you're` : "You're",
      inviter: opts.inviter,
      days: String(days),
    },
  });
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

function rowToStaffProfile(r: Row): StaffProfile {
  const typ = parseEmployeeType(r.employee_type);
  const theme = parseThemePreference(r.theme_preference) ?? "system";
  return {
    jobTitle: (r.job_title as string) ?? null,
    employeeType: typ === undefined ? null : typ,
    organisation: (r.organisation as string) ?? null,
    timezone: (r.timezone as string) ?? null,
    themePreference: theme,
    notifyEmailProduct: r.notify_email_product == null ? true : Boolean(r.notify_email_product),
    notifyEmailSecurity: r.notify_email_security == null ? true : Boolean(r.notify_email_security),
  };
}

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
    lastRemindedAt: d(r.last_reminded_at),
    organisationId: (r.organisation_id as string) ?? null,
    orgRole:
      r.org_role === "owner" || r.org_role === "admin" || r.org_role === "member"
        ? r.org_role
        : null,
    principal: r.principal === "external" ? "external" : "employee",
  };
}

function toOnboardingSettings(r: Row | null | undefined): OnboardingSettings {
  if (!r)
    return {
      ...DEFAULT_ONBOARDING_SETTINGS,
      resourceLinks: [...DEFAULT_ONBOARDING_SETTINGS.resourceLinks],
    };
  return {
    welcomeEmail: Boolean(r.welcome_email ?? true),
    checklist: Boolean(r.checklist ?? true),
    appsDirectory: Boolean(r.apps_directory ?? true),
    adminNotification: Boolean(r.admin_notification ?? true),
    inviteReminders: Boolean(r.invite_reminders ?? true),
    inviteExpiry: Boolean(r.invite_expiry ?? true),
    inviteExpiryDays: Number(r.invite_expiry_days ?? 7) || 7,
    resourceLinks: parseResourceLinks(r.resource_links),
    remindersLastSweepAt: d(r.reminders_last_sweep_at),
    updatedAt: d(r.updated_at) ?? new Date(0),
    updatedBy: (r.updated_by as string) ?? null,
  };
}

function toProgress(userId: string, r: Row | null | undefined): OnboardingProgress {
  return {
    userId,
    profileDone: Boolean(r?.profile_done),
    securityDone: Boolean(r?.security_done),
    appsDone: Boolean(r?.apps_done),
    dismissedAt: d(r?.dismissed_at),
    updatedAt: d(r?.updated_at) ?? new Date(0),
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

function toAuditRow(r: Row): AuditRow {
  return {
    id: r.id as string,
    actorId: (r.actor_id as string) ?? null,
    actorEmail: (r.actor_email as string) ?? null,
    action: r.action as string,
    target: (r.target as string) ?? null,
    detail: (r.detail as Record<string, unknown>) ?? null,
    ip: (r.ip as string) ?? null,
    requestId: (r.request_id as string) ?? null,
    createdAt: d(r.created_at)!,
  };
}

function toLogSettings(r?: Row | null): LogSettings {
  return {
    auditRetentionDays: clampRetentionDays(r?.audit_retention_days, DEFAULT_AUDIT_RETENTION_DAYS),
    emailRetentionDays: clampRetentionDays(r?.email_retention_days, DEFAULT_EMAIL_RETENTION_DAYS),
    lastPurgedAt: d(r?.last_purged_at),
  };
}

async function loadRoles(
  sql: { query: (q: string, params?: unknown[]) => Promise<unknown> },
  id?: string,
) {
  const roles = (
    id
      ? await sql.query(`SELECT * FROM role WHERE id = $1`, [id])
      : await sql.query(`SELECT * FROM role ORDER BY is_system DESC, name`)
  ) as Row[];
  if (!roles.length) return [];
  const ids = roles.map((r) => r.id as string);
  const ph = ids.map((_, i) => `$${i + 1}`).join(", ");
  const perms = (await sql.query(
    `SELECT role_id, permission FROM role_permission WHERE role_id IN (${ph})`,
    ids,
  )) as Row[];
  const byRole = new Map<string, string[]>();
  for (const p of perms) {
    const list = byRole.get(p.role_id as string) ?? [];
    list.push(p.permission as string);
    byRole.set(p.role_id as string, list);
  }
  return roles.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    description: (r.description as string) ?? null,
    isSystem: Boolean(r.is_system),
    permissions: byRole.get(r.id as string) ?? [],
    createdAt: new Date(r.created_at as string),
    updatedAt: new Date((r.updated_at as string) ?? (r.created_at as string)),
  }));
}

async function provisionOnStore(
  store: AccessStore,
  userId: string,
  email: string,
  confirmed: boolean,
) {
  const ids = await store.getUserRoleIds(userId);
  const joined = await provisionDomainOrganisation(
    store.orgs,
    userId,
    email,
    ids.some((id) => isAccessLevelId(id)),
    confirmed,
  );
  if (joined) await store.setUserRoleIds(userId, []);
}

async function finishInvites(
  store: AccessStore,
  userId: string,
  email: string,
  accepted: { organisationId: string | null; orgRole: string | null; principal: string }[],
) {
  const ids = await store.getUserRoleIds(userId);
  await applyAcceptedOrgInvites(
    store.orgs,
    userId,
    email,
    accepted,
    ids.some((id) => isAccessLevelId(id)),
  );
}

/** What someone wrote on their profile, or else the organisations they belong to. */
const ORGANISATION = `coalesce(nullif(organisation, ''),
  (SELECT string_agg(o.name, ', ' ORDER BY o.name) FROM organisation_member m
   JOIN organisation o ON o.id = m.organisation_id
   WHERE m.user_id = "user".id AND o.kind <> 'internal'))`;

export function neonAccessStore(env: Env): AccessStore {
  const sql = connect(env);
  const orgs = sqlOrgStore((q, p) => sql.query(q, p ?? []) as Promise<Record<string, unknown>[]>);
  const one = async (q: string, p: unknown[]) => {
    const rows = (await sql.query(q, p)) as Row[];
    return rows[0] ? toInvite(rows[0]) : null;
  };
  return {
    orgs,
    async createInvite(i) {
      if (i.principal === "external" && i.organisationId)
        await orgs.assertCapacity(i.organisationId);
      // One live invite per email: older pending ones stop working.
      await sql.query(
        `UPDATE invite SET revoked_at = now() WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [i.email],
      );
      const id = crypto.randomUUID();
      const invite = (await one(
        `INSERT INTO invite (
           id, email, name, token_hash, invited_by, expires_at, job_title, employee_type,
           organisation_id, org_role, principal
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
          id,
          i.email,
          i.name,
          i.tokenHash,
          i.invitedBy,
          i.expiresAt.toISOString(),
          i.jobTitle ?? null,
          i.employeeType ?? null,
          i.organisationId ?? null,
          i.orgRole ?? null,
          i.principal ?? "employee",
        ],
      ))!;
      if (i.roleIds?.length) await this.setInviteRoleIds(id, i.roleIds);
      return { ...invite, roleIds: i.roleIds ?? [] };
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
    async acceptInvites(email, userId, inviteId) {
      const accepted = (await sql.query(
        `UPDATE invite SET accepted_at = now(), accepted_user_id = $2
         WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL
           AND ($3::text IS NULL OR id = $3)
         RETURNING id, email, name, invited_by, job_title, employee_type, created_at,
                   organisation_id, org_role, principal`,
        [email, userId, inviteId ?? null],
      )) as Row[];
      if (!accepted.length) return [];
      await sql.query(
        `UPDATE "user" u SET
           job_title = COALESCE(
             (SELECT job_title FROM invite WHERE accepted_user_id = $1 AND job_title IS NOT NULL ORDER BY created_at DESC LIMIT 1),
             u.job_title
           ),
           employee_type = COALESCE(
             (SELECT employee_type FROM invite WHERE accepted_user_id = $1 AND employee_type IS NOT NULL ORDER BY created_at DESC LIMIT 1),
             u.employee_type
           )
         WHERE u.id = $1`,
        [userId],
      );
      const ids = accepted.map((r) => r.id as string);
      const ph = ids.map((_, i) => `$${i + 1}`).join(", ");
      const roleRows = ids.length
        ? ((await sql.query(
            `SELECT invite_id, role_id FROM invite_role WHERE invite_id IN (${ph})`,
            ids,
          )) as Row[])
        : [];
      const rolesByInvite = new Map<string, string[]>();
      for (const row of roleRows) {
        const inviteId = row.invite_id as string;
        const list = rolesByInvite.get(inviteId) ?? [];
        list.push(row.role_id as string);
        rolesByInvite.set(inviteId, list);
      }
      const allRoleIds = [...new Set(roleRows.map((r) => r.role_id as string))];
      if (allRoleIds.length) {
        const current = await this.getUserRoleIds(userId);
        await this.setUserRoleIds(userId, [...new Set([...current, ...allRoleIds])]);
      }
      const summaries = accepted.map((r) => ({
        id: r.id as string,
        email: r.email as string,
        name: (r.name as string) ?? null,
        invitedBy: (r.invited_by as string) ?? null,
        roleIds: rolesByInvite.get(r.id as string) ?? [],
        organisationId: (r.organisation_id as string) ?? null,
        orgRole:
          r.org_role === "owner" || r.org_role === "admin" || r.org_role === "member"
            ? r.org_role
            : null,
        principal: r.principal === "external" ? ("external" as const) : ("employee" as const),
      }));
      await finishInvites(this, userId, email, summaries);
      return summaries;
    },
    async listInvites(limit = 200, cursor, q = "") {
      const cur = decodeListCursor(cursor);
      const like = `%${q.toLowerCase().replace(/[%_\\]/g, "\\$&")}%`;
      const params: unknown[] = [limit, like];
      let where = `WHERE (lower(email) LIKE $2 OR lower(coalesce(name, '')) LIKE $2)`;
      if (cur) {
        where += ` AND (created_at, id) < ($3::timestamptz, $4)`;
        params.push(cur.at.toISOString(), cur.id);
      }
      const rows = (await sql.query(
        `SELECT * FROM invite ${where} ORDER BY created_at DESC, id DESC LIMIT $1`,
        params,
      )) as Row[];
      const invites = rows.map(toInvite);
      const roleMap = await this.getInvitesRoleIds(invites.map((i) => i.id));
      return invites.map((i) => ({ ...i, roleIds: roleMap.get(i.id) ?? [] }));
    },
    async countPendingInvites() {
      const rows = (await sql.query(
        `SELECT count(*)::int AS n FROM invite
         WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
        [],
      )) as { n: number }[];
      return rows[0]?.n ?? 0;
    },
    markInviteReminded: (id, when = new Date()) =>
      one(
        `UPDATE invite SET last_reminded_at = $2, sent_at = $2
         WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [id, when.toISOString()],
      ),
    async getOnboardingSettings() {
      const rows = (await sql.query(
        `SELECT * FROM onboarding_settings WHERE id = 'default'`,
        [],
      )) as Row[];
      if (!rows[0]) {
        await sql.query(
          `INSERT INTO onboarding_settings (id) VALUES ('default') ON CONFLICT DO NOTHING`,
          [],
        );
        return {
          ...DEFAULT_ONBOARDING_SETTINGS,
          resourceLinks: [...DEFAULT_ONBOARDING_SETTINGS.resourceLinks],
        };
      }
      return toOnboardingSettings(rows[0]);
    },
    async updateOnboardingSettings(patch, updatedBy) {
      const current = await this.getOnboardingSettings();
      const next: OnboardingSettings = {
        ...current,
        ...patch,
        resourceLinks: patch.resourceLinks ? [...patch.resourceLinks] : current.resourceLinks,
        updatedAt: new Date(),
        updatedBy,
      };
      await sql.query(
        `INSERT INTO onboarding_settings (
           id, welcome_email, checklist, apps_directory, admin_notification,
           invite_reminders, invite_expiry, invite_expiry_days, resource_links,
           reminders_last_sweep_at, updated_at, updated_by
         ) VALUES (
           'default', $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, now(), $10
         )
         ON CONFLICT (id) DO UPDATE SET
           welcome_email = EXCLUDED.welcome_email,
           checklist = EXCLUDED.checklist,
           apps_directory = EXCLUDED.apps_directory,
           admin_notification = EXCLUDED.admin_notification,
           invite_reminders = EXCLUDED.invite_reminders,
           invite_expiry = EXCLUDED.invite_expiry,
           invite_expiry_days = EXCLUDED.invite_expiry_days,
           resource_links = EXCLUDED.resource_links,
           updated_at = now(),
           updated_by = EXCLUDED.updated_by`,
        [
          next.welcomeEmail,
          next.checklist,
          next.appsDirectory,
          next.adminNotification,
          next.inviteReminders,
          next.inviteExpiry,
          next.inviteExpiryDays,
          JSON.stringify(next.resourceLinks as ResourceLink[]),
          current.remindersLastSweepAt?.toISOString() ?? null,
          updatedBy,
        ],
      );
      return this.getOnboardingSettings();
    },
    async markReminderSweep(when = new Date()) {
      await sql.query(
        `INSERT INTO onboarding_settings (id, reminders_last_sweep_at, updated_at)
         VALUES ('default', $1, now())
         ON CONFLICT (id) DO UPDATE SET reminders_last_sweep_at = EXCLUDED.reminders_last_sweep_at`,
        [when.toISOString()],
      );
    },
    async getOnboardingProgress(userId) {
      const rows = (await sql.query(`SELECT * FROM onboarding_progress WHERE user_id = $1`, [
        userId,
      ])) as Row[];
      return toProgress(userId, rows[0]);
    },
    async setOnboardingProgress(userId, patch) {
      const current = await this.getOnboardingProgress(userId);
      const next = {
        profileDone: patch.profileDone ?? current.profileDone,
        securityDone: patch.securityDone ?? current.securityDone,
        appsDone: patch.appsDone ?? current.appsDone,
        dismissedAt: patch.dismissedAt !== undefined ? patch.dismissedAt : current.dismissedAt,
      };
      await sql.query(
        `INSERT INTO onboarding_progress (
           user_id, profile_done, security_done, apps_done, dismissed_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (user_id) DO UPDATE SET
           profile_done = EXCLUDED.profile_done,
           security_done = EXCLUDED.security_done,
           apps_done = EXCLUDED.apps_done,
           dismissed_at = EXCLUDED.dismissed_at,
           updated_at = now()`,
        [
          userId,
          next.profileDone,
          next.securityDone,
          next.appsDone,
          next.dismissedAt?.toISOString() ?? null,
        ],
      );
      return this.getOnboardingProgress(userId);
    },
    async listAdminEmails() {
      const rows = (await sql.query(
        `SELECT DISTINCT lower(u.email) AS email
         FROM "user" u
         WHERE coalesce(u.banned, false) = false
           AND (
             u.role = 'admin'
             OR EXISTS (
               SELECT 1 FROM user_role ur WHERE ur.user_id = u.id AND ur.role_id = 'admin'
             )
           )
         ORDER BY 1`,
        [],
      )) as Row[];
      return rows.map((r) => r.email as string).filter(Boolean);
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
        `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, ip, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          e.id ?? crypto.randomUUID(),
          e.actorId,
          e.actorEmail,
          e.action,
          e.target ?? null,
          e.detail ? JSON.stringify(e.detail) : null,
          e.ip ?? null,
          e.requestId ?? currentRequestId(),
        ],
      );
    },
    async listAudit(limit = 50, cursor) {
      const page = await this.listAuditPage({
        q: "",
        actor: "",
        action: "",
        target: "",
        from: null,
        to: null,
        cursor: decodeLogCursor(cursor ?? null),
        limit,
      });
      return page.rows;
    },
    async listAuditPage(filter) {
      const conditions: string[] = [];
      const params: unknown[] = [];
      const add = (val: unknown) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (filter.actor) {
        const p = add(filter.actor.toLowerCase());
        conditions.push(
          `(lower(coalesce(actor_id, '')) = ${p} OR lower(coalesce(actor_email, '')) = ${p} OR lower(coalesce(actor_email, '')) LIKE ${add("%" + filter.actor.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%")})`,
        );
      }
      if (filter.action) {
        conditions.push(`action = ${add(filter.action)}`);
      }
      if (filter.target) {
        const needle = filter.target.toLowerCase();
        const exact = add(needle);
        const like = add("%" + needle.replace(/[%_\\]/g, "\\$&") + "%");
        conditions.push(
          `(lower(coalesce(target, '')) = ${exact} OR lower(coalesce(target, '')) LIKE ${like} OR lower(coalesce(detail->>'userId', '')) = ${exact} OR lower(coalesce(detail->>'organisationId', '')) = ${exact} OR lower(coalesce(detail->>'slug', '')) = ${exact})`,
        );
      }
      if (filter.from) conditions.push(`created_at >= ${add(filter.from.toISOString())}`);
      if (filter.to) conditions.push(`created_at < ${add(filter.to.toISOString())}`);
      if (filter.q) {
        const like = add("%" + filter.q.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%");
        conditions.push(
          `(lower(coalesce(actor_email, '')) LIKE ${like} OR lower(action) LIKE ${like} OR lower(coalesce(target, '')) LIKE ${like} OR lower(coalesce(request_id, '')) LIKE ${like} OR lower(coalesce(detail::text, '')) LIKE ${like})`,
        );
      }
      if (filter.cursor) {
        const at = add(filter.cursor.at);
        const id = add(filter.cursor.id);
        conditions.push(`(created_at, id) < (${at}::timestamptz, ${id})`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      params.push(filter.limit + 1);
      const rows = (await sql.query(
        `SELECT * FROM audit_log ${where} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
        params,
      )) as Row[];
      return pageRows(rows.map(toAuditRow), filter.limit);
    },
    async countRecentActions(actorId, seconds) {
      const rows = (await sql.query(
        `SELECT count(*)::int AS n FROM audit_log
         WHERE actor_id = $1 AND created_at > now() - make_interval(secs => $2)
           AND action <> 'view_as.page' AND coalesce(detail->>'bulk', '') <> 'true'`,
        [actorId, seconds],
      )) as { n: number }[];
      return rows[0]?.n ?? 0;
    },
    async linkedApps(userId) {
      const oidc = (await sql
        .query(
          `SELECT DISTINCT c.client_id, c.name FROM oauth_client c
         WHERE c.client_id IN (
           SELECT client_id FROM oauth_refresh_token WHERE user_id = $1
           UNION SELECT client_id FROM oauth_access_token WHERE user_id = $1)
         ORDER BY c.name`,
          [userId],
        )
        .catch(() => [])) as Row[];
      const fb = (await sql.query(
        `SELECT project_id FROM firebase_link WHERE user_id = $1 ORDER BY project_id`,
        [userId],
      )) as Row[];
      return [
        ...oidc.map((r) => ({
          id: r.client_id as string,
          name: r.name as string,
          kind: "oidc" as const,
        })),
        ...fb.map((r) => ({
          id: r.project_id as string,
          name: FIREBASE_APPS[r.project_id as string] ?? (r.project_id as string),
          kind: "firebase" as const,
        })),
      ];
    },
    async emailWording(id, organisationId) {
      const rows = await sql.query(
        `SELECT DISTINCT ON (organisation_id) organisation_id, content FROM email_wording
         WHERE wording = $1 AND (organisation_id IS NULL OR organisation_id = $2)
         ORDER BY organisation_id, created_at DESC`,
        [id, organisationId],
      );
      const pick = (own: boolean) =>
        rows.find((r) => (r.organisation_id !== null) === own)?.content as Wording | null;
      return pick(true) ?? pick(false) ?? null;
    },
    orgBrand: (organisationId) => loadBrand(sql, organisationId),
    async isSuppressed(email) {
      const rows = await sql.query(`SELECT 1 FROM email_suppression WHERE email = lower($1)`, [
        email.trim(),
      ]);
      return rows.length > 0;
    },
    async listLauncherClients() {
      const rows = (await sql
        .query(
          `SELECT client_id, name, uri, icon, metadata, redirect_uris, disabled
           FROM oauth_client
           WHERE coalesce(disabled, false) = false
           ORDER BY name, client_id`,
          [],
        )
        .catch(() => [])) as Row[];
      return rows.map((r) => ({
        clientId: r.client_id as string,
        name: (r.name as string) ?? null,
        uri: (r.uri as string) ?? null,
        icon: (r.icon as string) ?? null,
        metadata: r.metadata ?? null,
        redirectUris: (r.redirect_uris as string[]) ?? [],
        disabled: Boolean(r.disabled),
      }));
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
    async listEmails(limit = 50, cursor) {
      const page = await this.listEmailsPage({
        q: "",
        status: "",
        to: "",
        from: null,
        toDate: null,
        cursor: decodeLogCursor(cursor ?? null),
        limit,
      });
      return page.rows;
    },
    async listEmailsPage(filter) {
      const conditions: string[] = [];
      const params: unknown[] = [];
      const add = (val: unknown) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (filter.status && filter.status !== "all") {
        conditions.push(`lower(status) = ${add(filter.status.toLowerCase())}`);
      }
      if (filter.to) {
        const needle = filter.to.toLowerCase();
        conditions.push(
          `(lower(to_email) = ${add(needle)} OR lower(to_email) LIKE ${add("%" + needle.replace(/[%_\\]/g, "\\$&") + "%")})`,
        );
      }
      if (filter.from) conditions.push(`sent_at >= ${add(filter.from.toISOString())}`);
      if (filter.toDate) conditions.push(`sent_at < ${add(filter.toDate.toISOString())}`);
      if (filter.q) {
        const like = add("%" + filter.q.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%");
        conditions.push(
          `(lower(to_email) LIKE ${like} OR lower(coalesce(from_email, '')) LIKE ${like} OR lower(subject) LIKE ${like} OR lower(template) LIKE ${like} OR lower(status) LIKE ${like} OR lower(coalesce(error, '')) LIKE ${like})`,
        );
      }
      if (filter.cursor) {
        const at = add(filter.cursor.at);
        const id = add(filter.cursor.id);
        conditions.push(`(sent_at, id) < (${at}::timestamptz, ${id})`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      params.push(filter.limit + 1);
      const rows = (await sql.query(
        `SELECT * FROM email_log ${where} ORDER BY sent_at DESC, id DESC LIMIT $${params.length}`,
        params,
      )) as Row[];
      return pageRows(rows.map(toEmailLog), filter.limit);
    },
    async getLogSettings() {
      const rows = (await sql.query(
        `SELECT * FROM log_settings WHERE id = 'default'`,
        [],
      )) as Row[];
      return toLogSettings(rows[0]);
    },
    async setLogSettings(patch, updatedBy) {
      const current = await this.getLogSettings();
      const next = {
        auditRetentionDays: clampRetentionDays(
          patch.auditRetentionDays ?? current.auditRetentionDays,
          DEFAULT_AUDIT_RETENTION_DAYS,
        ),
        emailRetentionDays: clampRetentionDays(
          patch.emailRetentionDays ?? current.emailRetentionDays,
          DEFAULT_EMAIL_RETENTION_DAYS,
        ),
      };
      const rows = (await sql.query(
        `INSERT INTO log_settings (id, audit_retention_days, email_retention_days, updated_at, updated_by)
         VALUES ('default', $1, $2, now(), $3)
         ON CONFLICT (id) DO UPDATE SET
           audit_retention_days = EXCLUDED.audit_retention_days,
           email_retention_days = EXCLUDED.email_retention_days,
           updated_at = now(),
           updated_by = EXCLUDED.updated_by
         RETURNING *`,
        [next.auditRetentionDays, next.emailRetentionDays, updatedBy],
      )) as Row[];
      return toLogSettings(rows[0]);
    },
    async purgeExpiredLogs() {
      const settings = await this.getLogSettings();
      // Rows still waiting to be copied elsewhere stay until they have been.
      const [audit] = (await sql.query(`SELECT purge_audit_log($1, $2) AS removed`, [
        settings.auditRetentionDays,
        await copiedTo(sql as Sql, env),
      ])) as Row[];
      const emails = (await sql.query(
        `DELETE FROM email_log WHERE sent_at < now() - make_interval(days => $1) RETURNING id`,
        [settings.emailRetentionDays],
      )) as Row[];
      await sql.query(`UPDATE log_settings SET last_purged_at = now() WHERE id = 'default'`, []);
      return { audit: Number(audit?.removed ?? 0), emails: emails.length };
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
    async listDirectoryUsers({
      q,
      offset,
      limit,
      status = "all",
      role,
      withoutLevel,
      organisation,
      employeeType,
      unconfirmed,
      sort = "-joined",
      tag,
    }) {
      const query = (q || "").trim().toLowerCase();
      const conditions: string[] = [];
      const whereParams: unknown[] = [];
      const addParam = (val: unknown) => {
        whereParams.push(val);
        return `$${whereParams.length}`;
      };
      if (query) {
        const escaped = query.replace(/[%_\\]/g, "\\$&");
        const prefix = addParam(escaped + "%");
        const contains = addParam("%" + escaped + "%");
        // Prefix on lower(email) can use user_email_lower_idx; contains uses the
        // pg_trgm GIN indexes from 0019_admin_list_indexes.sql.
        conditions.push(
          `(lower(email) LIKE ${prefix} ESCAPE '\\' OR lower(email) LIKE ${contains} ESCAPE '\\' OR lower(coalesce(name, '')) LIKE ${contains} ESCAPE '\\')`,
        );
      }
      if (status === "active") {
        conditions.push(`COALESCE(banned, false) = false`);
      } else if (status === "disabled") {
        conditions.push(`COALESCE(banned, false) = true`);
      }
      if (unconfirmed) {
        conditions.push(`COALESCE(email_verified, false) = false`);
      }
      if (role) {
        const p = addParam(role);
        conditions.push(
          `EXISTS (SELECT 1 FROM user_role ur WHERE ur.user_id = "user".id AND ur.role_id = ${p})`,
        );
      }
      if (employeeType) {
        const p = addParam(employeeType);
        conditions.push(`employee_type = ${p}`);
      }
      if (withoutLevel) {
        conditions.push(
          `principal = 'employee' AND banned IS NOT TRUE AND NOT EXISTS (SELECT 1 FROM user_role ur WHERE ur.user_id = "user".id)`,
        );
      }
      if (organisation) {
        const likeOrg =
          "%" +
          organisation
            .trim()
            .toLowerCase()
            .replace(/[%_\\]/g, "\\$&") +
          "%";
        const p = addParam(likeOrg);
        conditions.push(`lower(coalesce(${ORGANISATION}, '')) LIKE ${p}`);
      }
      if (tag) {
        conditions.push(
          `EXISTS (SELECT 1 FROM entity_tag t WHERE t.entity = 'user' AND t.entity_id = "user".id AND t.tag = ${addParam(tag)})`,
        );
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const lastActiveExpr = `(SELECT MAX(s.updated_at) FROM session s WHERE s.user_id = "user".id)`;
      const direction = sort.startsWith("-") ? "DESC" : "ASC";
      const by: Record<string, string> = {
        name: `lower(coalesce(nullif(name, ''), email))`,
        active: lastActiveExpr,
        joined: "created_at",
      };
      const key = by[sort.replace(/^-/, "")] ? sort.replace(/^-/, "") : "joined";
      const orderBy = `ORDER BY ${by[key]} ${direction} NULLS LAST, created_at DESC, id`;
      const lim = `$${whereParams.length + 1}`;
      const off = `$${whereParams.length + 2}`;
      const [rows, countRows] = (await Promise.all([
        sql.query(
          `SELECT id, email, name, role, banned, email_verified, job_title, employee_type, ${ORGANISATION} AS organisation, created_at,
                  ${lastActiveExpr} AS last_active_at
           FROM "user" ${where}
           ${orderBy}
           LIMIT ${lim} OFFSET ${off}`,
          [...whereParams, limit, offset],
        ),
        sql.query(`SELECT COUNT(*)::int AS n FROM "user" ${where}`, whereParams),
      ])) as [Row[], Row[]];
      return {
        total: (countRows[0]?.n as number) ?? rows.length,
        users: rows.map((r) => ({
          id: r.id as string,
          email: r.email as string,
          name: (r.name as string) ?? "",
          role: (r.role as string) ?? "user",
          banned: Boolean(r.banned),
          emailVerified: Boolean(r.email_verified),
          jobTitle: (r.job_title as string) ?? null,
          employeeType: (r.employee_type as string) ?? null,
          organisation: (r.organisation as string) ?? null,
          createdAt: new Date(r.created_at as string),
          lastActiveAt: r.last_active_at ? new Date(r.last_active_at as string) : null,
        })),
      };
    },
    async getStaffProfile(userId) {
      const map = await this.getStaffProfiles([userId]);
      return map.get(userId) ?? { ...EMPTY_STAFF_PROFILE };
    },
    async getStaffProfiles(userIds) {
      const out = new Map<string, StaffProfile>();
      if (!userIds.length) return out;
      const placeholders = userIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = (await sql.query(
        `SELECT id, job_title, employee_type, organisation, timezone,
                theme_preference, notify_email_product, notify_email_security
           FROM "user" WHERE id IN (${placeholders})`,
        userIds,
      )) as Row[];
      for (const r of rows) {
        out.set(r.id as string, rowToStaffProfile(r));
      }
      return out;
    },

    async setStaffProfile(userId, profile) {
      await sql.query(
        `UPDATE "user" SET
           job_title = $2,
           employee_type = $3,
           organisation = $4,
           timezone = $5,
           theme_preference = $6,
           notify_email_product = $7,
           notify_email_security = $8,
           updated_at = now()
         WHERE id = $1`,
        [
          userId,
          profile.jobTitle,
          profile.employeeType,
          profile.organisation,
          profile.timezone,
          profile.themePreference,
          profile.notifyEmailProduct,
          profile.notifyEmailSecurity,
        ],
      );
    },
    async ensureSystemRoles() {
      // Runs on every sign-in and token request (via applyAccessDefaults), and each query over
      // Neon HTTP is a Worker subrequest. Read the current state in one round trip and only
      // write what is out of date, in batched statements: the old one-row-per-query sync
      // made ~86 requests and broke the OIDC token endpoint with "Too many subrequests".
      const { SYSTEM_ROLE_IDS, SYSTEM_ROLES, PERMISSION_KEYS } =
        await import("../../../packages/permissions/src/index");
      const rows = (await sql.query(
        `SELECT r.id, r.name, r.description, rp.permission
           FROM role r LEFT JOIN role_permission rp ON rp.role_id = r.id
          WHERE r.id = ANY($1)`,
        [[...SYSTEM_ROLE_IDS]],
      )) as Row[];
      const existing = new Map<string, { name: string; description: string; perms: Set<string> }>();
      for (const row of rows) {
        const id = row.id as string;
        let entry = existing.get(id);
        if (!entry) {
          entry = {
            name: row.name as string,
            description: (row.description as string) ?? "",
            perms: new Set(),
          };
          existing.set(id, entry);
        }
        if (row.permission) entry.perms.add(row.permission as string);
      }
      for (const id of SYSTEM_ROLE_IDS) {
        const def = SYSTEM_ROLES[id];
        const current = existing.get(id);
        if (!current) {
          await sql.query(
            `INSERT INTO role (id, name, description, is_system) VALUES ($1, $2, $3, true) ON CONFLICT (id) DO NOTHING`,
            [def.id, def.name, def.description],
          );
          if (def.permissions.length) {
            await sql.query(
              `INSERT INTO role_permission (role_id, permission) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
              [def.id, [...def.permissions]],
            );
          }
          continue;
        }
        // Admin and Owner always hold every current catalogue key. Other system
        // levels stay pinned to SYSTEM_ROLES (so new keys like cafe.sessions.host
        // land on Intern/Staff/Leadership without a one-off migration).
        const wantedList =
          id === "admin" || id === "owner" ? [...PERMISSION_KEYS] : [...def.permissions];
        const wanted = new Set<string>(wantedList);
        const inSync =
          current.perms.size === wanted.size && [...wanted].every((key) => current.perms.has(key));
        if (!inSync) {
          await sql.query(
            `DELETE FROM role_permission WHERE role_id = $1 AND NOT (permission = ANY($2::text[]))`,
            [id, wantedList],
          );
          await sql.query(
            `INSERT INTO role_permission (role_id, permission) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
            [id, wantedList],
          );
        }
        if (current.name !== def.name || current.description !== (def.description ?? "")) {
          await sql.query(
            `UPDATE role SET name = $2, description = $3, updated_at = now() WHERE id = $1`,
            [def.id, def.name, def.description],
          );
        }
      }
    },
    async listRoles(opts) {
      if (opts?.sync !== false) await this.ensureSystemRoles();
      return loadRoles(sql);
    },
    async getRole(id) {
      const all = await loadRoles(sql, id);
      return all[0] ?? null;
    },
    async createRole(input) {
      const id = crypto.randomUUID();
      try {
        await sql.query(
          `INSERT INTO role (id, name, description, is_system) VALUES ($1, $2, $3, false)`,
          [id, input.name, input.description],
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes("role_name") || msg.includes("unique") || msg.includes("duplicate")) {
          return { error: "A role with that name already exists." };
        }
        throw e;
      }
      for (const key of input.permissions) {
        await sql.query(`INSERT INTO role_permission (role_id, permission) VALUES ($1, $2)`, [
          id,
          key,
        ]);
      }
      const created = (await loadRoles(sql, id))[0];
      if (!created) return { error: "Role not found." };
      return created;
    },
    async updateRole(id, input) {
      const current = (await loadRoles(sql, id))[0];
      if (!current) return null;
      if (
        current.isSystem &&
        (current.id === "admin" || current.id === "owner") &&
        input.permissions
      ) {
        return { error: "Owner and Admin always have every permission." };
      }
      if (input.name && input.name !== current.name) {
        try {
          await sql.query(`UPDATE role SET name = $2, updated_at = now() WHERE id = $1`, [
            id,
            input.name,
          ]);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (msg.includes("unique") || msg.includes("duplicate"))
            return { error: "A role with that name already exists." };
          throw e;
        }
      }
      if (input.description !== undefined) {
        await sql.query(`UPDATE role SET description = $2, updated_at = now() WHERE id = $1`, [
          id,
          input.description,
        ]);
      }
      if (input.permissions && current.id !== "admin" && current.id !== "owner") {
        await sql.query(`DELETE FROM role_permission WHERE role_id = $1`, [id]);
        for (const key of input.permissions) {
          await sql.query(`INSERT INTO role_permission (role_id, permission) VALUES ($1, $2)`, [
            id,
            key,
          ]);
        }
        await sql.query(`UPDATE role SET updated_at = now() WHERE id = $1`, [id]);
      }
      const updated = (await loadRoles(sql, id))[0];
      if (!updated) return { error: "Role not found." };
      return updated;
    },
    async deleteRole(id) {
      const current = (await loadRoles(sql, id))[0];
      if (!current) return { error: "Role not found." };
      if (current.isSystem) return { error: "Default roles can't be deleted." };
      await sql.query(`DELETE FROM role WHERE id = $1`, [id]);
      return true;
    },
    async getUserRoleIds(userId) {
      const rows = (await sql.query(`SELECT role_id FROM user_role WHERE user_id = $1`, [
        userId,
      ])) as Row[];
      return rows.map((r) => r.role_id as string);
    },
    async getUsersRoleIds(userIds) {
      const out = new Map<string, string[]>();
      for (const id of userIds) out.set(id, []);
      if (!userIds.length) return out;
      const ph = userIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = (await sql.query(
        `SELECT user_id, role_id FROM user_role WHERE user_id IN (${ph})`,
        userIds,
      )) as Row[];
      for (const r of rows) {
        const list = out.get(r.user_id as string) ?? [];
        list.push(r.role_id as string);
        out.set(r.user_id as string, list);
      }
      return out;
    },
    async setUserRoleIds(userId, roleIds) {
      await sql.query(`DELETE FROM user_role WHERE user_id = $1`, [userId]);
      for (const roleId of roleIds) {
        await sql.query(
          `INSERT INTO user_role (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [userId, roleId],
        );
      }
      const isAdmin = roleIds.includes("admin") || roleIds.includes("owner");
      await sql.query(`UPDATE "user" SET role = $2 WHERE id = $1`, [
        userId,
        isAdmin ? "admin" : "user",
      ]);
    },
    async getInviteRoleIds(inviteId) {
      const rows = (await sql.query(`SELECT role_id FROM invite_role WHERE invite_id = $1`, [
        inviteId,
      ])) as Row[];
      return rows.map((r) => r.role_id as string);
    },
    async getInvitesRoleIds(inviteIds) {
      const out = new Map<string, string[]>();
      for (const id of inviteIds) out.set(id, []);
      if (!inviteIds.length) return out;
      const ph = inviteIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = (await sql.query(
        `SELECT invite_id, role_id FROM invite_role WHERE invite_id IN (${ph})`,
        inviteIds,
      )) as Row[];
      for (const r of rows) {
        const list = out.get(r.invite_id as string) ?? [];
        list.push(r.role_id as string);
        out.set(r.invite_id as string, list);
      }
      return out;
    },
    async setInviteRoleIds(inviteId, roleIds) {
      await sql.query(`DELETE FROM invite_role WHERE invite_id = $1`, [inviteId]);
      for (const roleId of roleIds) {
        await sql.query(
          `INSERT INTO invite_role (invite_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [inviteId, roleId],
        );
      }
    },
    async listOverrides(userId) {
      const rows = (await sql.query(
        `SELECT id, permission, effect, reason FROM permission_override WHERE user_id = $1 ORDER BY permission`,
        [userId],
      )) as Row[];
      return rows.map((r) => ({
        id: r.id as string,
        permission: r.permission as string,
        effect: r.effect as "grant" | "deny",
        reason: (r.reason as string) ?? null,
      }));
    },
    async listOverridesForUsers(userIds) {
      const out = new Map<
        string,
        { id: string; permission: string; effect: "grant" | "deny"; reason: string | null }[]
      >();
      for (const id of userIds) out.set(id, []);
      if (!userIds.length) return out;
      const ph = userIds.map((_, i) => `$${i + 1}`).join(", ");
      const rows = (await sql.query(
        `SELECT id, user_id, permission, effect, reason FROM permission_override WHERE user_id IN (${ph}) ORDER BY permission`,
        userIds,
      )) as Row[];
      for (const r of rows) {
        const list = out.get(r.user_id as string) ?? [];
        list.push({
          id: r.id as string,
          permission: r.permission as string,
          effect: r.effect as "grant" | "deny",
          reason: (r.reason as string) ?? null,
        });
        out.set(r.user_id as string, list);
      }
      return out;
    },
    async setOverride(userId, input) {
      await sql.query(
        `INSERT INTO permission_override (id, user_id, permission, effect, reason, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (user_id, permission) DO UPDATE SET effect = EXCLUDED.effect, reason = EXCLUDED.reason, updated_at = now()`,
        [crypto.randomUUID(), userId, input.permission, input.effect, input.reason],
      );
    },
    async deleteOverride(userId, permission) {
      const rows = (await sql.query(
        `DELETE FROM permission_override WHERE user_id = $1 AND permission = $2 RETURNING id`,
        [userId, permission],
      )) as Row[];
      return Boolean(rows[0]);
    },
    async effectivePermissions(userId, opts) {
      const {
        ACCESS_LEVELS,
        evaluateEffectivePermissions,
        isAlwaysOwnerEmail,
        permissionsClaim,
        primaryAccessLevel,
        holdsAllPermissions,
      } = await import("../../../packages/permissions/src/index");
      const { externalEffective, employeeIdentity } = await import("./rbac");
      const resolution = await orgs.resolve(userId);
      if (resolution.principal === "external") return externalEffective(resolution);
      const meta = (await sql.query(`SELECT email, role FROM "user" WHERE id = $1`, [
        userId,
      ])) as Row[];
      const email = opts?.email ?? (meta[0]?.email as string | undefined) ?? null;
      const legacyAdmin = opts?.legacyAdmin ?? meta[0]?.role === "admin";
      const alwaysOwner = isAlwaysOwnerEmail(email, undefined);
      const protectedAdmin = alwaysOwner;
      const roleIds = await this.getUserRoleIds(userId);
      const roles = await loadRoles(sql);
      const permissionsByRole: Record<string, string[]> = {};
      for (const r of roles) permissionsByRole[r.id] = r.permissions;
      const overrides = await this.listOverrides(userId);
      const input = {
        roleIds,
        permissionsByRole,
        overrides,
        legacyAdmin,
        alwaysOwner,
        protectedAdmin,
      };
      const permissions = evaluateEffectivePermissions(input);
      const owner = holdsAllPermissions(input) || roleIds.includes("owner");
      const candidates = [
        alwaysOwner || owner ? "owner" : null,
        primaryAccessLevel(roleIds),
        legacyAdmin ? "admin" : null,
      ].filter((id): id is keyof typeof ACCESS_LEVELS => Boolean(id));
      candidates.sort((a, b) => ACCESS_LEVELS[b].rank - ACCESS_LEVELS[a].rank);
      const accessLevel = candidates[0] ?? null;
      return {
        roleIds,
        roles: roles.filter((r) => roleIds.includes(r.id)).map((r) => ({ id: r.id, name: r.name })),
        overrides,
        permissions,
        permissionsClaim: permissionsClaim(permissions, { owner }),
        legacyAdmin: legacyAdmin || owner,
        protectedAdmin,
        alwaysOwner,
        accessLevel,
        owner,
        ...employeeIdentity(resolution),
      };
    },
    async countAdmins() {
      const rows = (await sql.query(
        `SELECT COUNT(*)::int AS n FROM (
           SELECT u.id FROM "user" u
           WHERE u.role = 'admin' AND COALESCE(u.banned, false) = false
           UNION
           SELECT ur.user_id FROM user_role ur
           JOIN "user" u ON u.id = ur.user_id
           WHERE ur.role_id IN ('admin', 'owner') AND COALESCE(u.banned, false) = false
         ) t`,
      )) as Row[];
      return (rows[0]?.n as number) ?? 0;
    },
    async countOwners() {
      const { ALWAYS_OWNER_EMAILS } = await import("../../../packages/permissions/src/index");
      const rows = (await sql.query(
        `SELECT COUNT(*)::int AS n FROM (
           SELECT ur.user_id AS id FROM user_role ur
           JOIN "user" u ON u.id = ur.user_id
           WHERE ur.role_id = 'owner' AND COALESCE(u.banned, false) = false
           UNION
           SELECT u.id FROM "user" u
           WHERE lower(u.email) = ANY($1::text[]) AND COALESCE(u.banned, false) = false
         ) t`,
        [[...ALWAYS_OWNER_EMAILS]],
      )) as Row[];
      return (rows[0]?.n as number) ?? 0;
    },
    async applyAccessDefaults(userId, email) {
      const { isAlwaysOwnerEmail, matchesDomainDefault, domainDefaultAccessLevel } =
        await import("../../../packages/permissions/src/index");
      const { withAccessLevel } = await import("./rbac");
      await this.ensureSystemRoles();
      const current = await this.getUserRoleIds(userId);
      if ((await orgs.getPrincipal(userId)) === "external") return;
      if (isAlwaysOwnerEmail(email)) {
        if (!current.includes("owner")) {
          await this.setUserRoleIds(userId, withAccessLevel(current, "owner"));
        }
        await orgs.ensureEmployeeMembership(userId, await this.getUserRoleIds(userId));
        return;
      }
      const hasLevel = current.some((id) => isAccessLevelId(id));
      if (!hasLevel && matchesDomainDefault(email)) {
        await this.setUserRoleIds(userId, withAccessLevel(current, domainDefaultAccessLevel()));
      }
      if (!(await joinsCustomerByDomain(orgs, email))) {
        await orgs.ensureEmployeeMembership(userId, await this.getUserRoleIds(userId));
      }
    },
    async emailForUser(userId) {
      const rows = (await sql.query(`SELECT email FROM "user" WHERE id = $1`, [userId])) as Row[];
      return (rows[0]?.email as string) ?? null;
    },
    async provisionDomainOrganisation(userId, email, confirmed) {
      await provisionOnStore(this, userId, email, confirmed);
    },
  };
}

/** In-memory store for tests. */
export function memoryAccessStore() {
  const invites: (Invite & { tokenHash: string; acceptedUserId?: string })[] = [];
  const domains = new Map<string, AllowedDomain>();
  const auditRows: AuditRow[] = [];
  let logSettings: LogSettings = {
    auditRetentionDays: DEFAULT_AUDIT_RETENTION_DAYS,
    emailRetentionDays: DEFAULT_EMAIL_RETENTION_DAYS,
    lastPurgedAt: null,
  };
  const firebaseApps = new Map<string, LinkedApp[]>();
  const launcherClients: LauncherClientRecord[] = [];
  const emails: EmailLog[] = [];
  const staff = new Map<string, StaffProfile>();
  const roles = new Map<string, RoleRecord>();
  const userRoles = new Map<string, string[]>();
  const inviteRoles = new Map<string, string[]>();
  const overrides = new Map<
    string,
    { id: string; permission: string; effect: "grant" | "deny"; reason: string | null }[]
  >();
  const userMeta = new Map<string, { email: string; legacyAdmin: boolean; banned?: boolean }>();
  let onboardingSettings: OnboardingSettings = {
    ...DEFAULT_ONBOARDING_SETTINGS,
    resourceLinks: [...DEFAULT_ONBOARDING_SETTINGS.resourceLinks],
  };
  const progress = new Map<string, OnboardingProgress>();
  const pending = (i: Invite) => inviteStatus(i) === "pending";
  const orgs = memoryOrgStore({
    pendingInvites(organisationId) {
      return invites
        .filter(
          (invite) =>
            invite.organisationId === organisationId &&
            invite.principal === "external" &&
            pending(invite),
        )
        .map((invite) => ({
          id: invite.id,
          email: invite.email,
          name: invite.name,
          role: invite.orgRole ?? "member",
          expiresAt: invite.expiresAt,
        }));
    },
    userEmail(userId) {
      return userMeta.get(userId)?.email ?? null;
    },
  });
  const store: AccessStore & {
    invites: typeof invites;
    auditRows: typeof auditRows;
    firebaseApps: typeof firebaseApps;
    launcherClients: typeof launcherClients;
    emails: typeof emails;
    staff: typeof staff;
    userMeta: typeof userMeta;
  } = {
    invites,
    auditRows,
    firebaseApps,
    launcherClients,
    emails,
    staff,
    userMeta,
    orgs,
    async createInvite(i) {
      if (i.principal === "external" && i.organisationId)
        await orgs.assertCapacity(i.organisationId);
      for (const old of invites)
        if (old.email === i.email && pending(old)) old.revokedAt = new Date();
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
        lastRemindedAt: null,
        roleIds: i.roleIds ?? [],
        organisationId: i.organisationId ?? null,
        orgRole: i.orgRole ?? null,
        principal: i.principal ?? ("employee" as const),
      };
      invites.push(invite);
      if (i.roleIds?.length) inviteRoles.set(invite.id, [...i.roleIds]);
      return { ...invite, roleIds: i.roleIds ?? [] };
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
    async acceptInvites(email, userId, inviteId) {
      let applied: StaffProfile | null = null;
      const roleIds: string[] = [];
      const accepted: AcceptedInviteSummary[] = [];
      for (const i of invites)
        if (
          i.email === email &&
          !i.acceptedAt &&
          !i.revokedAt &&
          (!inviteId || i.id === inviteId)
        ) {
          i.acceptedAt = new Date();
          i.acceptedUserId = userId;
          if (i.jobTitle || i.employeeType) {
            applied = {
              ...EMPTY_STAFF_PROFILE,
              jobTitle: i.jobTitle,
              employeeType: i.employeeType,
            };
          }
          const ids = inviteRoles.get(i.id) ?? i.roleIds ?? [];
          if (i.principal !== "external") {
            for (const r of ids) if (!roleIds.includes(r)) roleIds.push(r);
          }
          accepted.push({
            id: i.id,
            email: i.email,
            name: i.name,
            invitedBy: i.invitedBy,
            roleIds: i.principal === "external" ? [] : [...ids],
          });
        }
      if (applied) {
        const prev = staff.get(userId) ?? { ...EMPTY_STAFF_PROFILE };
        staff.set(userId, {
          ...prev,
          jobTitle: applied.jobTitle ?? prev.jobTitle,
          employeeType: applied.employeeType ?? prev.employeeType,
        });
      }
      if (roleIds.length) {
        const current = userRoles.get(userId) ?? [];
        userRoles.set(userId, [...new Set([...current, ...roleIds])]);
      }
      const acceptedRows = invites.filter((invite) => accepted.some((row) => row.id === invite.id));
      await finishInvites(this, userId, email, acceptedRows);
      return accepted;
    },
    async listInvites(limit = 200, cursor) {
      const cur = decodeListCursor(cursor);
      const rows = afterCursor(
        [...invites].reverse(),
        cur,
        (i) => i.createdAt,
        (i) => i.id,
      )
        .slice(0, limit)
        .map((i) => ({ ...i, roleIds: inviteRoles.get(i.id) ?? i.roleIds ?? [] }));
      return rows;
    },
    async countPendingInvites() {
      return invites.filter((i) => inviteStatus(i) === "pending").length;
    },
    async markInviteReminded(id, when = new Date()) {
      const i = invites.find((x) => x.id === id && !x.acceptedAt && !x.revokedAt);
      if (!i) return null;
      i.lastRemindedAt = when;
      i.sentAt = when;
      return { ...i };
    },
    async getOnboardingSettings() {
      return {
        ...onboardingSettings,
        resourceLinks: [...onboardingSettings.resourceLinks],
      };
    },
    async updateOnboardingSettings(patch, updatedBy) {
      onboardingSettings = {
        ...onboardingSettings,
        ...patch,
        resourceLinks: patch.resourceLinks
          ? [...patch.resourceLinks]
          : [...onboardingSettings.resourceLinks],
        updatedAt: new Date(),
        updatedBy,
      };
      return this.getOnboardingSettings();
    },
    async markReminderSweep(when = new Date()) {
      onboardingSettings = { ...onboardingSettings, remindersLastSweepAt: when };
    },
    async getOnboardingProgress(userId) {
      return (
        progress.get(userId) ?? {
          userId,
          profileDone: false,
          securityDone: false,
          appsDone: false,
          dismissedAt: null,
          updatedAt: new Date(0),
        }
      );
    },
    async setOnboardingProgress(userId, patch) {
      const current = await this.getOnboardingProgress(userId);
      const next: OnboardingProgress = {
        userId,
        profileDone: patch.profileDone ?? current.profileDone,
        securityDone: patch.securityDone ?? current.securityDone,
        appsDone: patch.appsDone ?? current.appsDone,
        dismissedAt: patch.dismissedAt !== undefined ? patch.dismissedAt : current.dismissedAt,
        updatedAt: new Date(),
      };
      progress.set(userId, next);
      return { ...next };
    },
    async listAdminEmails() {
      const out: string[] = [];
      for (const [id, meta] of userMeta) {
        if (meta.banned) continue;
        const rolesFor = userRoles.get(id) ?? [];
        if (meta.legacyAdmin || rolesFor.includes("admin")) out.push(normalizeEmail(meta.email));
      }
      return [...new Set(out)].sort();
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
      auditRows.push({
        id: e.id ?? crypto.randomUUID(),
        actorId: e.actorId,
        actorEmail: e.actorEmail,
        action: e.action,
        target: e.target ?? null,
        detail: e.detail ?? null,
        ip: e.ip ?? null,
        requestId: e.requestId ?? currentRequestId(),
        createdAt: new Date(),
      });
    },
    async listAudit(limit = 50, cursor) {
      const page = await this.listAuditPage({
        q: "",
        actor: "",
        action: "",
        target: "",
        from: null,
        to: null,
        cursor: decodeLogCursor(cursor ?? null),
        limit,
      });
      return page.rows;
    },
    async listAuditPage(filter) {
      const matched = [...auditRows].reverse().filter((row) => auditRowMatches(row, filter));
      return pageRows(matched, filter.limit);
    },
    async countRecentActions(actorId, seconds) {
      const since = Date.now() - seconds * 1000;
      return auditRows.filter((r) => r.actorId === actorId && r.createdAt.getTime() > since).length;
    },
    async linkedApps(userId) {
      return firebaseApps.get(userId) ?? [];
    },
    async listLauncherClients() {
      return launcherClients.filter((c) => !c.disabled).map((c) => ({ ...c }));
    },
    async recordEmail(input) {
      const now = input.sentAt ?? new Date();
      const existing = input.resendId
        ? emails.find((e) => e.resendId === input.resendId)
        : undefined;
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
    async listEmails(limit = 50, cursor) {
      const page = await this.listEmailsPage({
        q: "",
        status: "",
        to: "",
        from: null,
        toDate: null,
        cursor: decodeLogCursor(cursor ?? null),
        limit,
      });
      return page.rows;
    },
    async listEmailsPage(filter) {
      const matched = [...emails].reverse().filter((row) => emailRowMatches(row, filter));
      return pageRows(matched, filter.limit);
    },
    async getLogSettings() {
      return { ...logSettings };
    },
    async setLogSettings(patch, _updatedBy) {
      logSettings = {
        auditRetentionDays: clampRetentionDays(
          patch.auditRetentionDays ?? logSettings.auditRetentionDays,
          DEFAULT_AUDIT_RETENTION_DAYS,
        ),
        emailRetentionDays: clampRetentionDays(
          patch.emailRetentionDays ?? logSettings.emailRetentionDays,
          DEFAULT_EMAIL_RETENTION_DAYS,
        ),
        lastPurgedAt: logSettings.lastPurgedAt,
      };
      return { ...logSettings };
    },
    async purgeExpiredLogs() {
      const now = Date.now();
      const auditCut = now - logSettings.auditRetentionDays * 86400000;
      const emailCut = now - logSettings.emailRetentionDays * 86400000;
      let audit = 0;
      let emailCount = 0;
      for (let i = auditRows.length - 1; i >= 0; i--) {
        if (auditRows[i]!.createdAt.getTime() < auditCut) {
          auditRows.splice(i, 1);
          audit += 1;
        }
      }
      for (let i = emails.length - 1; i >= 0; i--) {
        if (emails[i]!.sentAt.getTime() < emailCut) {
          emails.splice(i, 1);
          emailCount += 1;
        }
      }
      logSettings.lastPurgedAt = new Date();
      return { audit, emails: emailCount };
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
      return staff.get(userId) ?? { ...EMPTY_STAFF_PROFILE };
    },
    async listDirectoryUsers() {
      return null;
    },
    async getStaffProfiles(userIds) {
      const out = new Map<string, StaffProfile>();
      for (const id of userIds) out.set(id, staff.get(id) ?? { ...EMPTY_STAFF_PROFILE });
      return out;
    },

    async setStaffProfile(userId, profile) {
      staff.set(userId, { ...EMPTY_STAFF_PROFILE, ...profile });
    },
    async ensureSystemRoles() {
      const now = new Date();
      for (const id of SYSTEM_ROLE_IDS) {
        const def = SYSTEM_ROLES[id];
        if (!roles.has(id)) {
          roles.set(id, {
            id: def.id,
            name: def.name,
            description: def.description,
            isSystem: true,
            permissions: [...def.permissions],
            createdAt: now,
            updatedAt: now,
          });
        } else {
          const row = roles.get(id)!;
          row.permissions =
            id === "admin" || id === "owner" ? [...PERMISSION_KEYS] : [...def.permissions];
          row.name = def.name;
          row.description = def.description;
          row.updatedAt = now;
        }
      }
    },
    async listRoles() {
      await this.ensureSystemRoles();
      return [...roles.values()].sort(
        (a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name),
      );
    },
    async getRole(id) {
      await this.ensureSystemRoles();
      const row = roles.get(id);
      return row ? { ...row, permissions: [...row.permissions] } : null;
    },
    async createRole(input) {
      await this.ensureSystemRoles();
      if ([...roles.values()].some((r) => r.name.toLowerCase() === input.name.toLowerCase())) {
        return { error: "A role with that name already exists." };
      }
      const now = new Date();
      const row = {
        id: crypto.randomUUID(),
        name: input.name,
        description: input.description,
        isSystem: false,
        permissions: [...input.permissions],
        createdAt: now,
        updatedAt: now,
      };
      roles.set(row.id, row);
      return { ...row, permissions: [...row.permissions] };
    },
    async updateRole(id, input) {
      await this.ensureSystemRoles();
      const current = roles.get(id);
      if (!current) return null;
      if (
        current.isSystem &&
        (current.id === "admin" || current.id === "owner") &&
        input.permissions
      ) {
        return { error: "Owner and Admin always have every permission." };
      }
      if (input.name && input.name !== current.name) {
        if (
          [...roles.values()].some(
            (r) => r.id !== id && r.name.toLowerCase() === input.name!.toLowerCase(),
          )
        ) {
          return { error: "A role with that name already exists." };
        }
        current.name = input.name;
      }
      if (input.description !== undefined) current.description = input.description;
      if (input.permissions && current.id !== "admin" && current.id !== "owner") {
        current.permissions = [...input.permissions];
      }
      current.updatedAt = new Date();
      return { ...current, permissions: [...current.permissions] };
    },
    async deleteRole(id) {
      await this.ensureSystemRoles();
      const current = roles.get(id);
      if (!current) return { error: "Role not found." };
      if (current.isSystem) return { error: "Default roles can't be deleted." };
      roles.delete(id);
      for (const [uid, list] of userRoles)
        userRoles.set(
          uid,
          list.filter((r) => r !== id),
        );
      for (const [iid, list] of inviteRoles)
        inviteRoles.set(
          iid,
          list.filter((r) => r !== id),
        );
      return true;
    },
    async getUserRoleIds(userId) {
      return [...(userRoles.get(userId) ?? [])];
    },
    async getUsersRoleIds(userIds) {
      const out = new Map<string, string[]>();
      for (const id of userIds) out.set(id, [...(userRoles.get(id) ?? [])]);
      return out;
    },
    async setUserRoleIds(userId, roleIds) {
      userRoles.set(userId, [...roleIds]);
      const meta = userMeta.get(userId);
      if (meta) {
        userMeta.set(userId, {
          ...meta,
          legacyAdmin: roleIds.includes("admin") || roleIds.includes("owner"),
        });
      }
    },
    async getInviteRoleIds(inviteId) {
      return [...(inviteRoles.get(inviteId) ?? [])];
    },
    async getInvitesRoleIds(inviteIds) {
      const out = new Map<string, string[]>();
      for (const id of inviteIds) out.set(id, [...(inviteRoles.get(id) ?? [])]);
      return out;
    },
    async setInviteRoleIds(inviteId, roleIds) {
      inviteRoles.set(inviteId, [...roleIds]);
      const inv = invites.find((x) => x.id === inviteId);
      if (inv) inv.roleIds = [...roleIds];
    },
    async listOverrides(userId) {
      return [...(overrides.get(userId) ?? [])];
    },
    async listOverridesForUsers(userIds) {
      const out = new Map<
        string,
        { id: string; permission: string; effect: "grant" | "deny"; reason: string | null }[]
      >();
      for (const id of userIds) out.set(id, [...(overrides.get(id) ?? [])]);
      return out;
    },
    async setOverride(userId, input) {
      const list = overrides.get(userId) ?? [];
      const existing = list.find((o) => o.permission === input.permission);
      if (existing) {
        existing.effect = input.effect;
        existing.reason = input.reason;
      } else {
        list.push({
          id: crypto.randomUUID(),
          permission: input.permission,
          effect: input.effect,
          reason: input.reason,
        });
        overrides.set(userId, list);
      }
    },
    async deleteOverride(userId, permission) {
      const list = overrides.get(userId) ?? [];
      const next = list.filter((o) => o.permission !== permission);
      overrides.set(userId, next);
      return next.length !== list.length;
    },
    async effectivePermissions(userId, opts) {
      const {
        ACCESS_LEVELS,
        evaluateEffectivePermissions,
        isAlwaysOwnerEmail,
        permissionsClaim,
        primaryAccessLevel,
        holdsAllPermissions,
      } = await import("../../../packages/permissions/src/index");
      const { externalEffective, employeeIdentity } = await import("./rbac");
      const resolution = await orgs.resolve(userId);
      if (resolution.principal === "external") return externalEffective(resolution);
      await this.ensureSystemRoles();
      const meta = userMeta.get(userId);
      const email = opts?.email ?? meta?.email ?? null;
      const legacyAdmin = opts?.legacyAdmin ?? meta?.legacyAdmin ?? false;
      const alwaysOwner = isAlwaysOwnerEmail(email);
      const protectedAdmin = alwaysOwner;
      const roleIds = await this.getUserRoleIds(userId);
      const permissionsByRole: Record<string, string[]> = {};
      for (const r of roles.values()) permissionsByRole[r.id] = r.permissions;
      const ov = await this.listOverrides(userId);
      const input = {
        roleIds,
        permissionsByRole,
        overrides: ov,
        legacyAdmin,
        alwaysOwner,
        protectedAdmin,
      };
      const permissions = evaluateEffectivePermissions(input);
      const owner = holdsAllPermissions(input) || roleIds.includes("owner");
      const candidates = [
        alwaysOwner || owner ? "owner" : null,
        primaryAccessLevel(roleIds),
        legacyAdmin ? "admin" : null,
      ].filter((id): id is keyof typeof ACCESS_LEVELS => Boolean(id));
      candidates.sort((a, b) => ACCESS_LEVELS[b].rank - ACCESS_LEVELS[a].rank);
      const accessLevel = candidates[0] ?? null;
      return {
        roleIds,
        roles: [...roles.values()]
          .filter((r) => roleIds.includes(r.id))
          .map((r) => ({ id: r.id, name: r.name })),
        overrides: ov,
        permissions,
        permissionsClaim: permissionsClaim(permissions, { owner }),
        legacyAdmin: legacyAdmin || owner,
        protectedAdmin,
        alwaysOwner,
        accessLevel,
        owner,
        ...employeeIdentity(resolution),
      };
    },
    async countAdmins() {
      const ids = new Set<string>();
      for (const [id, list] of userRoles) {
        if (list.includes("admin") || list.includes("owner")) ids.add(id);
      }
      for (const [id, meta] of userMeta) if (meta.legacyAdmin && !meta.banned) ids.add(id);
      return ids.size;
    },
    async countOwners() {
      const { isAlwaysOwnerEmail } = await import("../../../packages/permissions/src/index");
      const ids = new Set<string>();
      for (const [id, list] of userRoles) if (list.includes("owner")) ids.add(id);
      for (const [id, meta] of userMeta) {
        if (!meta.banned && isAlwaysOwnerEmail(meta.email)) ids.add(id);
      }
      return ids.size;
    },
    async applyAccessDefaults(userId, email) {
      const { isAlwaysOwnerEmail, matchesDomainDefault, domainDefaultAccessLevel } =
        await import("../../../packages/permissions/src/index");
      const { withAccessLevel } = await import("./rbac");
      await this.ensureSystemRoles();
      const normalized = email.toLowerCase();
      const prevMeta = userMeta.get(userId);
      userMeta.set(userId, {
        email: normalized,
        legacyAdmin: prevMeta?.legacyAdmin ?? false,
        banned: prevMeta?.banned,
      });
      if ((await orgs.getPrincipal(userId)) === "external") return;
      const current = await this.getUserRoleIds(userId);
      if (isAlwaysOwnerEmail(normalized)) {
        if (!current.includes("owner")) {
          await this.setUserRoleIds(userId, withAccessLevel(current, "owner"));
        }
        userMeta.set(userId, { email: normalized, legacyAdmin: true, banned: prevMeta?.banned });
        await orgs.ensureEmployeeMembership(userId, await this.getUserRoleIds(userId));
        return;
      }
      const hasLevel = current.some((id) => isAccessLevelId(id));
      if (!hasLevel && matchesDomainDefault(normalized)) {
        await this.setUserRoleIds(userId, withAccessLevel(current, domainDefaultAccessLevel()));
      }
      if (!(await joinsCustomerByDomain(orgs, normalized))) {
        await orgs.ensureEmployeeMembership(userId, await this.getUserRoleIds(userId));
      }
    },
    async emailForUser(userId) {
      return userMeta.get(userId)?.email ?? null;
    },
    async provisionDomainOrganisation(userId, email, confirmed) {
      userMeta.set(userId, {
        email: email.toLowerCase(),
        legacyAdmin: userMeta.get(userId)?.legacyAdmin ?? false,
        banned: userMeta.get(userId)?.banned,
      });
      await provisionOnStore(this, userId, email, confirmed);
    },
  };
  const now = new Date();
  for (const id of SYSTEM_ROLE_IDS) {
    const def = SYSTEM_ROLES[id];
    if (!roles.has(id)) {
      roles.set(id, {
        id: def.id,
        name: def.name,
        description: def.description,
        isSystem: true,
        permissions: id === "admin" || id === "owner" ? [...PERMISSION_KEYS] : [...def.permissions],
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return store;
}

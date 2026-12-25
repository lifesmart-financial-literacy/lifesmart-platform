import type { EmailChoice, Wanted } from "../email-choices";
import type { AuditListFilter, AuditRow, EmailListFilter, LogSettings } from "../log-query";
import type { Brand } from "../orgs/brand";
import type { EffectivePermissions, RbacError, RoleRecord } from "../rbac";
import type { EmailTemplate } from "../email";
import type { EmployeeType, StaffProfile } from "../staff";
import type { LauncherClientRecord } from "../apps";
import type { OnboardingProgress, OnboardingSettings } from "../onboarding";
import type { OrgApi, OrgRole } from "../orgs";
import type { PermissionOverride } from "../../../../packages/permissions/src/index";
import type { Wording } from "../email-wording";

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
  /** A personal note in the email. */
  message: string | null;
  /** How long its link works, in days. Null uses the length set for everyone. */
  validDays: number | null;
}

/** Which invitations to list. `organisationId` "staff" means those that join no organisation. */
export interface InviteFilter {
  status?: InviteStatus | null;
  organisationId?: string | null;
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

export type ListCursor = { at: Date; id: string };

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
    message?: string | null;
    validDays?: number | null;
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
  listInvites(
    limit?: number,
    cursor?: string,
    q?: string,
    filter?: InviteFilter,
  ): Promise<Invite[]>;
  /** How many are in each state, for the same search and organisation. */
  countInvites(q?: string, organisationId?: string | null): Promise<Record<InviteStatus, number>>;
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
  /** Whether they want this kind of email. See src/email-choices.ts. */
  wantsEmail?(email: string, choice: EmailChoice, inviteId?: string | null): Promise<Wanted>;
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
  /** How many people have each role. A role nobody has is not in it. */
  countRoleMembers(): Promise<Map<string, number>>;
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
    opts?: { email?: string | null },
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

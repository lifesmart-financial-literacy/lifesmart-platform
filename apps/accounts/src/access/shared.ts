import type { AccessStore, EmailLog, Invite, ListCursor } from "./types";
import {
  type AuditRow,
  DEFAULT_AUDIT_RETENTION_DAYS,
  DEFAULT_EMAIL_RETENTION_DAYS,
  type LogSettings,
  clampRetentionDays,
} from "../log-query";
import {
  DEFAULT_ONBOARDING_SETTINGS,
  type OnboardingProgress,
  type OnboardingSettings,
  parseResourceLinks,
} from "../onboarding";
import type { Env } from "../env";
import { type OrgApi, applyAcceptedOrgInvites, provisionDomainOrganisation } from "../orgs";
import type { Sql } from "../db";
import { type StaffProfile, parseEmployeeType, parseThemePreference } from "../staff";
import { isAccessLevelId } from "../../../../packages/permissions/src/index";

/** Default page size for admin invite, email and audit lists. */
export const ADMIN_LIST_PAGE = 50;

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

export type Row = Record<string, unknown>;

export const d = (v: unknown) => (v ? new Date(v as string) : null);

export function rowToStaffProfile(r: Row): StaffProfile {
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
    notifyEmailInvites: r.notify_email_invites == null ? true : Boolean(r.notify_email_invites),
    notifyEmailWeekly: Boolean(r.notify_email_weekly),
  };
}

export function toInvite(r: Row): Invite {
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
    message: (r.message as string) ?? null,
    validDays: r.valid_days ? Number(r.valid_days) : null,
  };
}

export function toOnboardingSettings(r: Row | null | undefined): OnboardingSettings {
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

export function toProgress(userId: string, r: Row | null | undefined): OnboardingProgress {
  return {
    userId,
    profileDone: Boolean(r?.profile_done),
    securityDone: Boolean(r?.security_done),
    appsDone: Boolean(r?.apps_done),
    dismissedAt: d(r?.dismissed_at),
    updatedAt: d(r?.updated_at) ?? new Date(0),
  };
}

export function toEmailLog(r: Row): EmailLog {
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

export function toAuditRow(r: Row): AuditRow {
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

export function toLogSettings(r?: Row | null): LogSettings {
  return {
    auditRetentionDays: clampRetentionDays(r?.audit_retention_days, DEFAULT_AUDIT_RETENTION_DAYS),
    emailRetentionDays: clampRetentionDays(r?.email_retention_days, DEFAULT_EMAIL_RETENTION_DAYS),
    lastPurgedAt: d(r?.last_purged_at),
  };
}

export async function provisionOnStore(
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

export async function finishInvites(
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

/** What every part of the Postgres store works with. */
export interface NeonTools {
  env: Env;
  sql: Sql;
  orgs: OrgApi;
  one: (q: string, p: unknown[]) => Promise<Invite | null>;
}

/** Some of the store. `this` is the whole of it, because the parts are joined in neonAccessStore. */
export type Part<K extends keyof AccessStore> = Pick<AccessStore, K> & ThisType<AccessStore>;

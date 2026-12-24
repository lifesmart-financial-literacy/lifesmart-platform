import type {
  AcceptedInviteSummary,
  AccessStore,
  AllowedDomain,
  EmailLog,
  Invite,
  LinkedApp,
  ListCursor,
} from "./types";
import {
  type AuditRow,
  DEFAULT_AUDIT_RETENTION_DAYS,
  DEFAULT_EMAIL_RETENTION_DAYS,
  type LogSettings,
  auditRowMatches,
  clampRetentionDays,
  decodeLogCursor,
  emailRowMatches,
  pageRows,
} from "../log-query";
import {
  DEFAULT_ONBOARDING_SETTINGS,
  type OnboardingProgress,
  type OnboardingSettings,
} from "../onboarding";
import { EMPTY_STAFF_PROFILE, type StaffProfile } from "../staff";
import type { LauncherClientRecord } from "../apps";
import {
  PERMISSION_KEYS,
  SYSTEM_ROLES,
  SYSTEM_ROLE_IDS,
  isAccessLevelId,
} from "../../../../packages/permissions/src/index";
import type { RoleRecord } from "../rbac";
import { currentRequestId } from "../observability";
import { decodeListCursor, finishInvites, provisionOnStore } from "./shared";
import { inviteStatus, normalizeEmail } from "./signup";
import { joinsCustomerByDomain, memoryOrgStore } from "../orgs";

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
      } = await import("../../../../packages/permissions/src/index");
      const { externalEffective, employeeIdentity } = await import("../rbac");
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
      const { isAlwaysOwnerEmail } = await import("../../../../packages/permissions/src/index");
      const ids = new Set<string>();
      for (const [id, list] of userRoles) if (list.includes("owner")) ids.add(id);
      for (const [id, meta] of userMeta) {
        if (!meta.banned && isAlwaysOwnerEmail(meta.email)) ids.add(id);
      }
      return ids.size;
    },
    async applyAccessDefaults(userId, email) {
      const { isAlwaysOwnerEmail, matchesDomainDefault, domainDefaultAccessLevel } =
        await import("../../../../packages/permissions/src/index");
      const { withAccessLevel } = await import("../rbac");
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

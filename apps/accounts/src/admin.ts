import type { Context, Hono } from "hono";
import type { AccessStore, EmailLog } from "./access";
import { ADMIN_LIST_PAGE, encodeListCursor } from "./access";
import {
  auditCsv,
  emailCsv,
  filterSummary,
  inviteIdFromMeta,
  parseAuditFilter,
  parseEmailFilter,
  type AuditRow,
} from "./log-query";
import type { EmployeeType } from "./staff";
import {
  hashInviteToken,
  inviteMail,
  inviteStatus,
  inviteUrl,
  isEmail,
  newInviteToken,
  normalizeDomain,
  normalizeEmail,
} from "./access";
import type { Auth } from "./auth";
import { evaluateMfa, factorsFor, mfaRequired, resetFactors, resolveMfa } from "./mfa";
import type { MfaStore } from "./mfa";
import {
  emailEnabled,
  fetchResendEmail,
  sendAndLogMail,
  shouldUpdateEmailStatus,
  statusFromResendEvent,
} from "./email";
import type { Env } from "./env";
import {
  maybeSendInviteReminders,
  resolveInviteTtlSeconds,
  sendTestWelcomeEmail,
} from "./onboarding-flow";
import { parseOnboardingPatch, publicOnboardingSettings } from "./onboarding";
import {
  applyProfilePatch,
  loadPublicProfile,
  parseProfilePatch,
  persistProfilePatch,
} from "./profile";
import { parseEmployeeType, parseJobTitle } from "./staff";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_IDS,
  actorAccessLevel,
  actorIsFullAdmin,
  actorIsOwner,
  canOpenAccountsAdmin,
  guardRoleAssignment,
  hasKey,
  isRbacError,
  parseAccessLevel,
  parseEffect,
  parsePermissionList,
  parseReason,
  parseRoleIds,
  parseRoleName,
  withAccessLevel,
} from "./rbac";
import {
  ACCESS_LEVELS as PERM_ACCESS_LEVELS,
  permissionGroups,
  isPermissionKey,
  isProtectedAdminEmail,
  isAlwaysOwnerEmail,
  evaluateEffectivePermissions,
  primaryAccessLevel,
  permissionsClaim,
  holdsAllPermissions,
  TENANT_TOOLS,
} from "../../../packages/permissions/src/index";
import {
  APP_IDS,
  createApiKey,
  isAppId,
  neonKeyStore,
  revokeApiKey,
  rotateApiKey,
  toPublicKey,
  type KeyStore,
} from "./keys";
import { isOrgRuleError, isOrgRole } from "./orgs";
import type { CreateOrgInput, EntitlementInput, OrgDetail } from "./orgs";
import {
  resolveDisableReason,
  revokeApiKeysCreatedBy,
  revokeOidcTokensForUser,
  USERS_DISABLE_PERMISSION,
} from "./disable-user";
import {
  cutStagingAccess,
  eligibleForStaffAccessGroup,
  restoreStagingAccess,
} from "./cloudflare-access";
import {
  deleteSessionById,
  listUserSessions,
  sessionAdapter,
  sessionPolicy,
  sweepIdleSessions,
  toPublicSession,
  usesAdminSessionPolicy,
} from "./sessions";

// Staff-only admin API behind /admin (role "admin" in the accounts database).
// Every change is checked server-side, rate limited (from the audit log, so it holds across
// Worker isolates) and audit-logged. Better Auth's own /api/auth/admin/* routes are blocked
// in app.ts so nothing bypasses this.

type AppEnv = { Bindings: Env };
export interface AdminDeps {
  auth: (env: Env) => Auth;
  access: (env: Env) => AccessStore;
  keys?: (env: Env) => KeyStore;
  /** Strong sign-in policy state. */
  mfa: (env: Env) => MfaStore;
  fetch: typeof fetch;
  /** First-party analytics when a signed-in user is refused an admin action. */
  onPermissionDenied?: (env: Env, resource: string) => void;
}

/** Changes per admin per minute. */
export const ADMIN_RATE_LIMIT = 30;

function slugResource(permission: string): string {
  return (
    permission
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "admin"
  );
}

type SessionUser = {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  role?: string | null;
  banned?: boolean | null;
};

export async function sessionUser(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  // Straight from the database, not the 5-minute cookie cache: a new or removed admin role, or
  // a disabled account, takes effect immediately.
  const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  return session ? (session.user as SessionUser) : null;
}

export function isAdmin(user: SessionUser | null): boolean {
  return Boolean(user && user.role === "admin" && !user.banned);
}

const publicInvite = (i: Awaited<ReturnType<AccessStore["listInvites"]>>[number]) => ({
  id: i.id,
  email: i.email,
  name: i.name,
  jobTitle: i.jobTitle,
  employeeType: i.employeeType,
  roleIds: i.roleIds ?? [],
  status: inviteStatus(i),
  createdAt: i.createdAt.toISOString(),
  sentAt: i.sentAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
  acceptedAt: i.acceptedAt?.toISOString() ?? null,
});

const publicEmail = (e: EmailLog) => ({
  id: e.id,
  to: e.toEmail,
  from: e.fromEmail,
  subject: e.subject,
  template: e.template,
  resendId: e.resendId,
  messageId: e.messageId,
  status: e.status,
  error: e.error,
  inviteId: inviteIdFromMeta(e.meta),
  sentAt: e.sentAt.toISOString(),
  updatedAt: e.updatedAt.toISOString(),
});

const publicAudit = (r: AuditRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

export function registerAdminRoutes(app: Hono<AppEnv>, deps: AdminDeps) {
  type C = Context<AppEnv>;

  async function guard(c: C, change: boolean, permission?: string | string[]) {
    c.header("cache-control", "no-store");
    if (change && c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return { error: c.json({ error: "FORBIDDEN_ORIGIN" }, 403) };
    }
    const auth = deps.auth(c.env);
    const user = await sessionUser(auth, c.req.raw.headers);
    if (!user) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) };
    const access = deps.access(c.env);
    const [effective, ctx] = await Promise.all([
      access.effectivePermissions(user.id, {
        email: user.email,
        legacyAdmin: user.role === "admin",
      }),
      auth.$context,
    ]);
    // Strong sign-in policy: a required account past its grace period with no second step
    // keeps its sign-in but loses the whole admin API until it enrols (see mfa.ts).
    const mfaStatus = await resolveMfa({ ctx, mfa: deps.mfa(c.env) }, user.id, effective);
    if (mfaStatus.state === "blocked") {
      deps.onPermissionDenied?.(c.env, "mfa");
      return {
        error: c.json(
          {
            error: "MFA_REQUIRED",
            message:
              "Your role requires two-step sign-in or a passkey. Set one up under Security to use the admin area.",
          },
          403,
        ),
      };
    }
    const open = canOpenAccountsAdmin(effective.permissions, effective.legacyAdmin);
    if (!open) {
      deps.onPermissionDenied?.(c.env, "admin");
      return { error: c.json({ error: "FORBIDDEN" }, 403) };
    }
    if (permission) {
      const need = Array.isArray(permission) ? permission : [permission];
      const claim = effective.permissionsClaim ?? effective.permissions;
      const ok = need.some((k) => hasKey(claim, k));
      if (!ok) {
        const resource = slugResource(need[0] ?? "admin");
        deps.onPermissionDenied?.(c.env, resource);
        return {
          error: c.json(
            { error: "FORBIDDEN", message: "You don't have permission to do that." },
            403,
          ),
        };
      }
    }
    if (change && (await access.countRecentActions(user.id, 60)) >= ADMIN_RATE_LIMIT) {
      return {
        error: c.json({ error: "RATE_LIMITED", message: "Too many changes. Wait a minute." }, 429),
      };
    }
    return { user, auth, access, effective };
  }

  function log(
    c: C,
    access: AccessStore,
    user: SessionUser,
    action: string,
    target: string,
    detail?: Record<string, unknown>,
  ) {
    return access.audit({
      actorId: user.id,
      actorEmail: user.email,
      action,
      target,
      detail: detail ?? null,
      ip: c.req.header("cf-connecting-ip") ?? null,
      requestId: c.req.header("cf-ray") ?? c.req.header("x-request-id") ?? null,
    });
  }

  async function maybePurgeLogs(access: AccessStore) {
    const settings = await access.getLogSettings();
    if (settings.lastPurgedAt && Date.now() - settings.lastPurgedAt.getTime() < 12 * 60 * 60 * 1000) {
      return;
    }
    await access.purgeExpiredLogs();
  }

  function csvFile(c: C, filename: string, body: string) {
    c.header("content-type", "text/csv; charset=utf-8");
    c.header("content-disposition", `attachment; filename="${filename}"`);
    c.header("cache-control", "no-store");
    return c.body(body);
  }

  function pageQuery(c: C, fallback = ADMIN_LIST_PAGE) {
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? fallback) || fallback));
    const cursor = (c.req.query("cursor") ?? "").trim().slice(0, 200) || undefined;
    return { limit, cursor };
  }

  async function body(c: C): Promise<Record<string, unknown>> {
    try {
      const b = await c.req.json();
      return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  async function send(
    c: C,
    access: AccessStore,
    user: SessionUser,
    to: string,
    name: string | null,
    token: string,
    inviteId: string,
  ) {
    const ttl = await resolveInviteTtlSeconds(access);
    await sendAndLogMail(
      c.env,
      inviteMail(c.env, {
        to,
        name,
        inviter: user.name || user.email,
        url: inviteUrl(c.env, token),
        days: Math.round(ttl / 86400),
      }),
      deps.fetch,
      access,
      { inviteId, via: "admin" },
    );
  }

  // ---- invites
  app.get("/api/admin/invites", async (c) => {
    const g = await guard(c, false, "accounts.invites.view");
    if ("error" in g) return g.error;
    void maybeSendInviteReminders(c.env, g.access, deps.fetch, {
      actorEmail: g.user.email,
    });
    const { limit, cursor } = pageQuery(c);
    const rows = await g.access.listInvites(limit + 1, cursor);
    const nextCursor =
      rows.length > limit ? encodeListCursor(rows[limit - 1]!.createdAt, rows[limit - 1]!.id) : null;
    return c.json({ invites: rows.slice(0, limit).map(publicInvite), nextCursor });
  });

  app.post("/api/admin/invites", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env))
      return c.json({ error: "EMAIL_DISABLED", message: "Email sending isn't configured." }, 503);
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    const name =
      String(b.name ?? "")
        .trim()
        .slice(0, 100) || null;
    const jobTitle = parseJobTitle(b.jobTitle ?? b.job_title);
    const employeeType = parseEmployeeType(b.employeeType ?? b.employee_type ?? b.type);
    if (jobTitle === undefined)
      return c.json({ error: "INVALID_TITLE", message: "Enter a shorter job title." }, 400);
    if (employeeType === undefined)
      return c.json(
        {
          error: "INVALID_TYPE",
          message: "Choose intern, full-time, part-time, fractional or contractor.",
        },
        400,
      );
    if (!isEmail(email))
      return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    const ctx = await g.auth.$context;
    if (await ctx.internalAdapter.findUserByEmail(email)) {
      return c.json(
        { error: "USER_EXISTS", message: "That email already has a LifeSmart account." },
        409,
      );
    }
    const token = newInviteToken();
    const accessLevel = parseAccessLevel(b.accessLevel ?? b.access_level);
    let requested = parseRoleIds(b.roleIds ?? b.roles) ?? [];
    if (accessLevel) requested = withAccessLevel(requested, accessLevel);
    const actorLevel = actorAccessLevel(g.effective);
    const actorOwner = actorIsOwner({
      ...g.effective,
      effective: g.effective.permissionsClaim ?? g.effective.permissions,
    });
    const actorAdmin = actorIsFullAdmin({
      ...g.effective,
      effective: g.effective.permissionsClaim ?? g.effective.permissions,
    });
    const blockedInvite = guardRoleAssignment({
      email: email,
      nextRoleIds: requested,
      previousRoleIds: [],
      adminCount: await g.access.countAdmins(),
      ownerCount: await g.access.countOwners(),
      actorIsAdmin: actorAdmin,
      actorIsOwner: actorOwner,
      actorLevel,
    });
    if (blockedInvite) {
      return c.json({ error: "FORBIDDEN", message: blockedInvite.error }, 403);
    }
    if (requested.length) {
      const known = new Set((await g.access.listRoles()).map((r) => r.id));
      if (requested.some((id) => !known.has(id))) {
        return c.json(
          { error: "INVALID_ROLES", message: "One of those roles doesn't exist." },
          400,
        );
      }
    }
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.createInvite({
      email,
      name,
      invitedBy: g.user.id,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + ttl * 1000),
      jobTitle,
      employeeType,
      roleIds: requested,
    });
    await log(c, g.access, g.user, "invite.created", email, {
      inviteId: invite.id,
      jobTitle,
      employeeType,
      roleIds: requested,
    });
    try {
      await send(c, g.access, g.user, email, name, token, invite.id);
    } catch {
      return c.json(
        {
          error: "EMAIL_FAILED",
          message: "Invite saved, but the email didn't send. Try Resend.",
          invite: publicInvite(invite),
        },
        502,
      );
    }
    return c.json({ invite: publicInvite(invite) }, 201);
  });

  app.post("/api/admin/invites/:id/resend", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      c.req.param("id"),
      await hashInviteToken(token),
      new Date(Date.now() + ttl * 1000),
    );
    if (!invite)
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.resent", invite.email, { inviteId: invite.id });
    try {
      await send(c, g.access, g.user, invite.email, invite.name, token, invite.id);
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "The email didn't send. Try again." }, 502);
    }
    return c.json({ invite: publicInvite(invite) });
  });

  app.post("/api/admin/invites/:id/link", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      c.req.param("id"),
      await hashInviteToken(token),
      new Date(Date.now() + ttl * 1000),
    );
    if (!invite)
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.link_copied", invite.email, { inviteId: invite.id });
    return c.json({ invite: publicInvite(invite), url: inviteUrl(c.env, token) });
  });

  app.post("/api/admin/invites/:id/revoke", async (c) => {
    const g = await guard(c, true, "accounts.invites.revoke");
    if ("error" in g) return g.error;
    const invite = await g.access.revokeInvite(c.req.param("id"));
    if (!invite)
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.revoked", invite.email, { inviteId: invite.id });
    return c.json({ invite: publicInvite(invite) });
  });

  // ---- users
  app.get("/api/admin/users", async (c) => {
    const g = await guard(c, false, "accounts.users.view");
    if ("error" in g) return g.error;
    try {
      const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 100);
      const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);
      const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") ?? 50) || 50));
      const rawStatus = (c.req.query("status") ?? "all").trim().toLowerCase();
      const status: "all" | "active" | "disabled" =
        rawStatus === "active" || rawStatus === "disabled" ? rawStatus : "all";
      const roleFilter = (c.req.query("role") ?? "").trim().slice(0, 64) || undefined;
      const orgFilter = (c.req.query("organisation") ?? "").trim().slice(0, 120) || undefined;
      const employeeTypeFilter =
        (c.req.query("employeeType") ?? "").trim().slice(0, 40) || undefined;
      const unconfirmed =
        c.req.query("unconfirmed") === "1" || c.req.query("unconfirmed") === "true";
      const rawSort = (c.req.query("sort") ?? "newest").trim().toLowerCase();
      const sort: "newest" | "name" | "last-active" =
        rawSort === "name" || rawSort === "last-active" ? rawSort : "newest";
      const directory = await g.access.listDirectoryUsers?.({
        q,
        offset,
        limit,
        status,
        role: roleFilter,
        organisation: orgFilter,
        employeeType: employeeTypeFilter,
        unconfirmed,
        sort,
      });
      let raw: (SessionUser & {
        emailVerified: boolean;
        createdAt: Date;
        jobTitle?: string | null;
        employeeType?: string | null;
        organisation?: string | null;
        lastActiveAt?: Date | null;
        updatedAt?: Date | string;
      })[];
      let total: number;
      if (directory) {
        total = directory.total;
        raw = directory.users.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role ?? "user",
          banned: u.banned,
          emailVerified: u.emailVerified,
          createdAt: u.createdAt,
          jobTitle: u.jobTitle,
          employeeType: u.employeeType,
          organisation: u.organisation ?? null,
          lastActiveAt: u.lastActiveAt ?? null,
        })) as typeof raw;
      } else {
        const result = await g.auth.api.listUsers({
          headers: c.req.raw.headers,
          query: {
            limit: 10000,
            offset: 0,
            sortBy: sort === "name" ? "name" : "createdAt",
            sortDirection: sort === "name" ? "asc" : "desc",
          },
        });
        raw = (result?.users ?? []) as typeof raw;
        if (q) {
          raw = raw.filter((u) => {
            const email = (u.email || "").toLowerCase();
            const name = (u.name || "").toLowerCase();
            return email.includes(q) || name.includes(q);
          });
        }
        if (status === "active") raw = raw.filter((u) => !u.banned);
        else if (status === "disabled") raw = raw.filter((u) => Boolean(u.banned));
        if (unconfirmed) raw = raw.filter((u) => !u.emailVerified);
        const allIds = raw.map((u) => u.id);
        const [allProfiles, allRoles] = await Promise.all([
          roleFilter || orgFilter || employeeTypeFilter
            ? g.access.getStaffProfiles(allIds)
            : Promise.resolve(new Map()),
          roleFilter ? g.access.getUsersRoleIds(allIds) : Promise.resolve(new Map()),
        ]);
        if (roleFilter) {
          raw = raw.filter((u) => (allRoles.get(u.id) ?? []).includes(roleFilter));
        }
        if (employeeTypeFilter) {
          raw = raw.filter((u) => allProfiles.get(u.id)?.employeeType === employeeTypeFilter);
        }
        if (orgFilter) {
          const needle = orgFilter.toLowerCase();
          raw = raw.filter((u) =>
            (allProfiles.get(u.id)?.organisation || u.organisation || "")
              .toLowerCase()
              .includes(needle),
          );
        }
        if (sort === "last-active") {
          const stamp = (u: (typeof raw)[number]) => {
            const v = u.lastActiveAt ?? u.updatedAt;
            const t = v ? new Date(v).getTime() : 0;
            return Number.isNaN(t) ? 0 : t;
          };
          raw.sort((a, b) => stamp(b) - stamp(a));
        }
        total = raw.length;
        raw = raw.slice(offset, offset + limit);
      }
      const ids = raw.map((u) => u.id);
      // Independent lookups: staff profiles, role ids, role catalogue, overrides.
      const [profiles, roleMap, roleRecords, overridesByUser] = await Promise.all([
        directory
          ? Promise.resolve(
              new Map(
                raw.map((u) => [
                  u.id,
                  {
                    jobTitle: u.jobTitle ?? null,
                    employeeType: (u.employeeType as EmployeeType | null) ?? null,
                    organisation: u.organisation ?? null,
                  },
                ]),
              ),
            )
          : g.access.getStaffProfiles(ids),
        g.access.getUsersRoleIds(ids),
        g.access.listRoles({ sync: false }),
        g.access.listOverridesForUsers(ids),
      ]);
      const roleName = new Map(roleRecords.map((r) => [r.id, r.name]));
      const permissionsByRole: Record<string, string[]> = {};
      for (const r of roleRecords) permissionsByRole[r.id] = r.permissions;
      const users = [];
      for (const u of raw) {
        const staff = profiles.get(u.id) ?? {
          jobTitle: null,
          employeeType: null,
          organisation: null,
        };
        const roleIds = roleMap.get(u.id) ?? [];
        const overrides = overridesByUser.get(u.id) ?? [];
        const legacyAdmin = u.role === "admin";
        const alwaysOwner = isAlwaysOwnerEmail(u.email);
        const protectedAdmin = alwaysOwner;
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
        const ranked = [
          alwaysOwner || owner ? ("owner" as const) : null,
          primaryAccessLevel(roleIds),
          legacyAdmin ? ("admin" as const) : null,
        ]
          .filter((id): id is keyof typeof PERM_ACCESS_LEVELS => Boolean(id))
          .sort((a, b) => PERM_ACCESS_LEVELS[b].rank - PERM_ACCESS_LEVELS[a].rank);
        const accessLevel = ranked[0] ?? null;
        const created = u.createdAt ? new Date(u.createdAt) : new Date();
        users.push({
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role ?? "user",
          jobTitle: staff.jobTitle,
          employeeType: staff.employeeType,
          organisation:
            (staff as { organisation?: string | null }).organisation ?? u.organisation ?? null,
          roleIds,
          roles: roleIds.map((id) => ({ id, name: roleName.get(id) ?? id })),
          accessLevel,
          owner,
          alwaysOwner,
          permissions,
          permissionsClaim: permissionsClaim(permissions, { owner }),
          overrides,
          disabled: Boolean(u.banned),
          emailVerified: u.emailVerified,
          createdAt: (Number.isNaN(created.getTime()) ? new Date() : created).toISOString(),
          lastActiveAt: (() => {
            const rawDate = u.lastActiveAt ?? u.updatedAt;
            if (!rawDate) return null;
            const active = new Date(rawDate);
            return Number.isNaN(active.getTime()) ? null : active.toISOString();
          })(),
        });
      }
      return c.json({ users, total });
    } catch (err) {
      console.error("list users failed", err);
      const message = err instanceof Error ? err.message : "Could not load users.";
      return c.json({ error: "LIST_USERS_FAILED", message }, 500);
    }
  });

  for (const action of ["disable", "enable"] as const) {
    app.post(`/api/admin/users/:id/${action}`, async (c) => {
      const g = await guard(c, true, USERS_DISABLE_PERMISSION);
      if ("error" in g) return g.error;
      const userId = c.req.param("id");
      if (userId === g.user.id)
        return c.json({ error: "SELF", message: "You can't disable your own account." }, 400);
      const ctx = await g.auth.$context;
      const target = await ctx.internalAdapter.findUserById(userId);
      if (!target) return c.json({ error: "NOT_FOUND" }, 404);
      const b = action === "disable" ? await body(c) : {};
      const reason = action === "disable" ? resolveDisableReason(parseReason(b.reason)) : null;
      if (action === "disable") {
        if (isProtectedAdminEmail(target.email) || isAlwaysOwnerEmail(target.email)) {
          return c.json({ error: "PROTECTED", message: "This account can't be disabled." }, 400);
        }
        const targetEff = await g.access.effectivePermissions(userId, {
          email: target.email,
          legacyAdmin: (target as { role?: string }).role === "admin",
        });
        if (targetEff.owner || targetEff.roleIds.includes("owner")) {
          if ((await g.access.countOwners()) <= 1) {
            return c.json(
              { error: "LAST_OWNER", message: "The last owner can't be removed." },
              400,
            );
          }
        }
        if (
          targetEff.roleIds.includes("admin") ||
          targetEff.roleIds.includes("owner") ||
          targetEff.legacyAdmin
        ) {
          if ((await g.access.countAdmins()) <= 1) {
            return c.json(
              { error: "LAST_ADMIN", message: "The last admin can't be removed." },
              400,
            );
          }
        }
        // Ban + delete browser sessions. Then revoke OIDC tokens (including
        // offline_access refresh tokens that survive session delete) and any
        // API keys this person created. Optionally cut Cloudflare Access for staging.
        await g.auth.api.banUser({
          headers: c.req.raw.headers,
          body: { userId, banReason: reason! },
        });
        const oidc = await revokeOidcTokensForUser(g.auth, userId);
        const keyStore = (deps.keys ?? ((env: Env) => neonKeyStore(env)))(c.env);
        const apiKeys = await revokeApiKeysCreatedBy(keyStore, target.email, g.user.email);
        const accessCut = await cutStagingAccess(c.env, target.email, deps.fetch);
        if (!accessCut.skipped && accessCut.error) {
          console.error("cloudflare access cut failed", {
            email: target.email,
            error: accessCut.error,
          });
        }
        await log(c, g.access, g.user, "user.disabled", target.email, {
          userId,
          reason,
          oidc,
          apiKeysRevoked: apiKeys,
          cloudflareAccess: accessCut,
        });
      } else {
        await g.auth.api.unbanUser({ headers: c.req.raw.headers, body: { userId } });
        const staff = await g.access.getStaffProfile(userId);
        const restoreStaffGroup = eligibleForStaffAccessGroup({
          email: target.email,
          emailVerified: (target as { emailVerified?: boolean }).emailVerified,
          role: (target as { role?: string }).role,
          employeeType: staff.employeeType,
        });
        const accessRestore = await restoreStagingAccess(
          c.env,
          target.email,
          { restoreStaffGroup },
          deps.fetch,
        );
        if (!accessRestore.skipped && accessRestore.error) {
          console.error("cloudflare access restore failed", {
            email: target.email,
            error: accessRestore.error,
          });
        }
        await log(c, g.access, g.user, "user.enabled", target.email, {
          userId,
          cloudflareAccess: accessRestore,
        });
      }
      return c.json({ ok: true });
    });
  }

  app.post("/api/admin/users/:id/resend-invite", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env))
      return c.json({ error: "EMAIL_DISABLED", message: "Email sending isn't configured." }, 503);
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const invites = await g.access.listInvites(200);
    const invite = invites.find((row) => {
      if (row.email !== target.email) return false;
      const status = inviteStatus(row);
      return status === "pending" || status === "expired";
    });
    if (invite) {
      const token = newInviteToken();
      const ttl = await resolveInviteTtlSeconds(g.access);
      const refreshed = await g.access.refreshInvite(
        invite.id,
        await hashInviteToken(token),
        new Date(Date.now() + ttl * 1000),
      );
      if (!refreshed)
        return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
      await log(c, g.access, g.user, "invite.resent", refreshed.email, {
        inviteId: refreshed.id,
        userId,
      });
      try {
        await send(c, g.access, g.user, refreshed.email, refreshed.name, token, refreshed.id);
      } catch {
        return c.json({ error: "EMAIL_FAILED", message: "The email didn't send. Try again." }, 502);
      }
      return c.json({ ok: true, via: "invite" });
    }
    if ((target as { emailVerified?: boolean }).emailVerified) {
      return c.json(
        {
          error: "NOTHING_TO_RESEND",
          message: "This person is already confirmed and has no pending invite.",
        },
        400,
      );
    }
    try {
      await g.auth.api.sendVerificationEmail({
        body: { email: target.email, callbackURL: "/?verified=1" },
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "The email didn't send. Try again.";
      return c.json({ error: "EMAIL_FAILED", message: detail }, 502);
    }
    await log(c, g.access, g.user, "user.verification_resent", target.email, { userId });
    return c.json({ ok: true, via: "verification" });
  });

  // ---- two-step sign-in: compliance for owners, and support-assisted reset (ENG-35)
  app.get("/api/admin/mfa", async (c) => {
    const g = await guard(c, false, "accounts.users.view");
    if ("error" in g) return g.error;
    const ctx = await g.auth.$context;
    const mfa = deps.mfa(c.env);
    const rows = await ctx.adapter.findMany<{
      id: string;
      email: string;
      name: string;
      role?: string | null;
      banned?: boolean | null;
    }>({ model: "user", limit: 1000 });
    const people = [];
    for (const u of rows) {
      if (u.banned) continue;
      const effective = await g.access.effectivePermissions(u.id, {
        email: u.email,
        legacyAdmin: u.role === "admin",
      });
      const required = mfaRequired(effective);
      const factors = await factorsFor(ctx, u.id);
      const status = evaluateMfa({
        required,
        ...factors,
        graceStartedAt: required ? await mfa.getGraceStart(u.id) : null,
      });
      people.push({
        id: u.id,
        email: u.email,
        name: u.name,
        required: status.required,
        state: status.state,
        totp: status.totp,
        passkeys: status.passkeys,
        deadline: status.deadline,
        daysLeft: status.daysLeft,
      });
    }
    const required = people.filter((p) => p.required);
    return c.json({
      summary: {
        required: required.length,
        compliant: required.filter((p) => p.state === "compliant").length,
        grace: required.filter((p) => p.state === "grace").length,
        blocked: required.filter((p) => p.state === "blocked").length,
      },
      people: required,
    });
  });

  app.post("/api/admin/users/:id/mfa-reset", async (c) => {
    const g = await guard(c, true, "accounts.users.mfa_reset");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    if (userId === g.user.id) {
      return c.json(
        { error: "SELF", message: "Change your own two-step sign-in on the Security page." },
        400,
      );
    }
    const b = await body(c);
    const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 300) : "";
    if (reason.length < 5) {
      return c.json(
        {
          error: "REASON_REQUIRED",
          message: "Say why (for example the support ticket) so the reset can be audited.",
        },
        400,
      );
    }
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const targetEff = await g.access.effectivePermissions(userId, {
      email: target.email,
      legacyAdmin: (target as { role?: string }).role === "admin",
    });
    const targetIsOwner = targetEff.owner || targetEff.alwaysOwner;
    if (targetIsOwner && !(g.effective.owner || g.effective.alwaysOwner)) {
      return c.json(
        { error: "OWNER_ONLY", message: "Only an owner can reset another owner." },
        403,
      );
    }
    const removed = await resetFactors(ctx, userId);
    await log(c, g.access, g.user, "mfa.reset", target.email, {
      userId,
      reason,
      hadTotp: removed.totp,
      passkeysRemoved: removed.passkeys,
    });
    if (emailEnabled(c.env)) {
      await sendAndLogMail(
        c.env,
        {
          to: target.email,
          subject: "Your LifeSmart two-step sign-in was reset",
          heading: "Two-step sign-in was reset",
          body: "A LifeSmart administrator removed the authenticator app and passkeys on your account and signed you out everywhere, after a support request. Sign in again and set them up on the Security page. If you did not ask for this, contact LifeSmart straight away.",
          action: {
            label: "Open Security",
            url: new URL("/security", c.env.ACCOUNTS_URL).toString(),
          },
          template: "other",
        },
        deps.fetch,
        g.access,
        { userId, via: "mfa_reset" },
      );
    }
    return c.json({ ok: true, removed });
  });

  // ---- allowed domains
  app.get("/api/admin/domains", async (c) => {
    const g = await guard(c, false, "accounts.domains.manage");
    if ("error" in g) return g.error;
    const domains = await g.access.listDomains();
    const owners = await g.access.orgs.domainOwners();
    return c.json({
      domains: domains.map((domain) => ({
        ...domain,
        organisation: owners.get(domain.domain) ?? null,
      })),
    });
  });
  app.post("/api/admin/domains", async (c) => {
    const g = await guard(c, true, "accounts.domains.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const domain = normalizeDomain(String(b.domain ?? ""));
    if (!domain)
      return c.json(
        { error: "INVALID_DOMAIN", message: "Enter a domain like school.org.uk." },
        400,
      );
    const note =
      String(b.note ?? "")
        .trim()
        .slice(0, 200) || null;
    await g.access.addDomain(domain, note, g.user.id);
    await log(c, g.access, g.user, "domain.added", domain, note ? { note } : undefined);
    return c.json({ ok: true, domain }, 201);
  });
  app.post("/api/admin/domains/:domain/remove", async (c) => {
    const g = await guard(c, true, "accounts.domains.manage");
    if ("error" in g) return g.error;
    const domain = normalizeDomain(c.req.param("domain")) ?? "";
    if (!(await g.access.removeDomain(domain))) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "domain.removed", domain);
    return c.json({ ok: true });
  });

  app.get("/api/admin/users/:id/sessions", async (c) => {
    const g = await guard(c, false, "accounts.users.view");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const targetEff = await g.access.effectivePermissions(userId, {
      email: target.email,
      legacyAdmin: (target as { role?: string }).role === "admin",
    });
    const adminPolicy = usesAdminSessionPolicy({
      role: (target as { role?: string | null }).role,
      permissions: targetEff.permissionsClaim ?? targetEff.permissions,
    });
    const adapter = await sessionAdapter(g.auth);
    const live = await sweepIdleSessions(adapter, userId, sessionPolicy(adminPolicy).idleSec);
    const sessions = live
      .map((row) => toPublicSession(row, { includeIp: true }))
      .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());
    return c.json({ sessions, email: target.email });
  });

  app.post("/api/admin/users/:id/sessions/revoke", async (c) => {
    const g = await guard(c, true, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const sessionId = typeof b.id === "string" ? b.id.trim() : "";
    if (!sessionId) return c.json({ error: "INVALID", message: "Choose a session to sign out." }, 400);
    const adapter = await sessionAdapter(g.auth);
    const rows = await listUserSessions(adapter, userId);
    const row = rows.find((s) => s.id === sessionId);
    if (!row) return c.json({ error: "NOT_FOUND", message: "That session is already signed out." }, 404);
    const ok = await deleteSessionById(adapter, sessionId);
    if (!ok) return c.json({ error: "REVOKE_FAILED", message: "Could not sign out that session." }, 500);
    await log(c, g.access, g.user, "session.revoked", target.email, {
      userId,
      sessionId,
      device: row.userAgent ?? null,
    });
    return c.json({ ok: true });
  });

  app.post("/api/admin/users/:id/staff", async (c) => {
    const g = await guard(c, true, "accounts.users.staff");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const jobTitle = parseJobTitle(b.jobTitle ?? b.job_title);
    const employeeType = parseEmployeeType(b.employeeType ?? b.employee_type ?? b.type);
    if (jobTitle === undefined)
      return c.json({ error: "INVALID_TITLE", message: "Enter a shorter job title." }, 400);
    if (employeeType === undefined)
      return c.json(
        {
          error: "INVALID_TYPE",
          message: "Choose intern, full-time, part-time, fractional or contractor.",
        },
        400,
      );
    const before = await g.access.getStaffProfile(userId);
    const next = applyProfilePatch(before, { jobTitle, employeeType });
    await g.access.setStaffProfile(userId, next);
    await log(c, g.access, g.user, "staff.updated", target.email, {
      userId,
      from: before,
      to: { jobTitle, employeeType },
    });
    return c.json({ ok: true, jobTitle, employeeType });
  });

  app.get("/api/admin/users/:id/profile", async (c) => {
    const g = await guard(c, false, "accounts.users.staff");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const profile = await loadPublicProfile(g.access, {
      id: target.id,
      email: target.email,
      name: target.name,
      image: target.image ?? null,
      emailVerified: (target as { emailVerified?: boolean }).emailVerified,
    });
    return c.json({ profile });
  });

  app.patch("/api/admin/users/:id/profile", async (c) => {
    const g = await guard(c, true, "accounts.users.staff");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const raw = await body(c);
    const parsed = parseProfilePatch(raw as Record<string, unknown>);
    if ("error" in parsed) {
      return c.json({ error: parsed.error, ...(parsed.field ? { field: parsed.field } : {}) }, 400);
    }
    const beforeStaff = await g.access.getStaffProfile(userId);
    const result = await persistProfilePatch(g.auth, g.access, userId, parsed);
    if (!result.ok) {
      const status = (result.status === 404 ? 404 : 400) as 400 | 404;
      return c.json({ error: result.error }, status);
    }
    const profile = await loadPublicProfile(g.access, result.user);
    await log(c, g.access, g.user, "profile.updated", target.email, {
      userId,
      from: beforeStaff,
      patch: parsed,
    });
    return c.json({ profile });
  });

  // ---- email log
  app.get("/api/admin/emails", async (c) => {
    const g = await guard(c, false, "accounts.email_log.view");
    if ("error" in g) return g.error;
    await maybePurgeLogs(g.access);
    const filter = parseEmailFilter(new URL(c.req.url));
    const page = await g.access.listEmailsPage(filter);
    return c.json({
      emails: page.rows.map(publicEmail),
      nextCursor: page.nextCursor,
      hasMore: Boolean(page.nextCursor),
    });
  });

  app.post("/api/admin/emails/export", async (c) => {
    const g = await guard(c, true, "accounts.email_log.export");
    if ("error" in g) return g.error;
    const filter = parseEmailFilter(new URL(c.req.url), { export: true });
    const page = await g.access.listEmailsPage(filter);
    await log(c, g.access, g.user, "email_log.exported", "email_log", {
      count: page.rows.length,
      filter: filterSummary(filter),
    });
    return csvFile(c, "email-log.csv", emailCsv(page.rows));
  });

  async function refreshOne(env: Env, access: AccessStore, id: string) {
    const row = await access.getEmail(id);
    if (!row?.resendId) return row;
    const live = await fetchResendEmail(env, row.resendId, deps.fetch);
    if (!live?.lastEvent) return row;
    const next = statusFromResendEvent(live.lastEvent);
    if (!shouldUpdateEmailStatus(row.status, next) && !live.messageId) return row;
    if (!shouldUpdateEmailStatus(row.status, next) && live.messageId) {
      return (
        (await access.updateEmailStatus(row.resendId, row.status, { messageId: live.messageId })) ??
        row
      );
    }
    return (
      (await access.updateEmailStatus(row.resendId, next, { messageId: live.messageId })) ?? row
    );
  }

  app.post("/api/admin/emails/refresh", async (c) => {
    const g = await guard(c, true, "accounts.email_log.refresh");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const filter = parseEmailFilter(new URL(c.req.url));
    const page = await g.access.listEmailsPage(filter);
    let updated = 0;
    for (const row of page.rows) {
      if (!row.resendId) continue;
      const next = await refreshOne(c.env, g.access, row.id);
      if (next && next.status !== row.status) updated += 1;
    }
    const fresh = await g.access.listEmailsPage(filter);
    return c.json({
      ok: true,
      updated,
      emails: fresh.rows.map(publicEmail),
      nextCursor: fresh.nextCursor,
      hasMore: Boolean(fresh.nextCursor),
    });
  });

  app.post("/api/admin/emails/:id/refresh", async (c) => {
    const g = await guard(c, true, "accounts.email_log.refresh");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const row = await refreshOne(c.env, g.access, c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ email: publicEmail(row) });
  });

  app.post("/api/admin/emails/:id/resend", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const row = await g.access.getEmail(c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    const inviteId = inviteIdFromMeta(row.meta);
    const pending = inviteId
      ? await g.access.getInvite(inviteId)
      : await g.access.findPendingInviteByEmail(row.toEmail);
    if (!pending || (inviteStatus(pending) !== "pending" && inviteStatus(pending) !== "expired")) {
      return c.json(
        { error: "NOTHING_TO_RESEND", message: "There is no pending invite to resend for this email." },
        400,
      );
    }
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      pending.id,
      await hashInviteToken(token),
      new Date(Date.now() + ttl * 1000),
    );
    if (!invite)
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.resent", invite.email, {
      inviteId: invite.id,
      emailId: row.id,
    });
    try {
      await send(c, g.access, g.user, invite.email, invite.name, token, invite.id);
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "The email didn't send. Try again." }, 502);
    }
    return c.json({ ok: true, invite: publicInvite(invite) });
  });

  app.post("/api/admin/emails/:id/invite-link", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    const row = await g.access.getEmail(c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    const inviteId = inviteIdFromMeta(row.meta);
    const pending = inviteId
      ? await g.access.getInvite(inviteId)
      : await g.access.findPendingInviteByEmail(row.toEmail);
    if (!pending || (inviteStatus(pending) !== "pending" && inviteStatus(pending) !== "expired")) {
      return c.json(
        { error: "NO_INVITE", message: "There is no pending invite link for this email." },
        400,
      );
    }
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      pending.id,
      await hashInviteToken(token),
      new Date(Date.now() + ttl * 1000),
    );
    if (!invite)
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.link_copied", invite.email, {
      inviteId: invite.id,
      emailId: row.id,
    });
    return c.json({ url: inviteUrl(c.env, token), invite: publicInvite(invite) });
  });

  // ---- audit
  app.get("/api/admin/audit", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
    await maybePurgeLogs(g.access);
    const filter = parseAuditFilter(new URL(c.req.url));
    const page = await g.access.listAuditPage(filter);
    return c.json({
      entries: page.rows.map(publicAudit),
      nextCursor: page.nextCursor,
      hasMore: Boolean(page.nextCursor),
    });
  });

  app.post("/api/admin/audit/export", async (c) => {
    const g = await guard(c, true, "accounts.audit.export");
    if ("error" in g) return g.error;
    const filter = parseAuditFilter(new URL(c.req.url), { export: true });
    const page = await g.access.listAuditPage(filter);
    await log(c, g.access, g.user, "audit.exported", "audit_log", {
      count: page.rows.length,
      filter: filterSummary(filter),
    });
    return csvFile(c, "audit-log.csv", auditCsv(page.rows));
  });

  app.get("/api/admin/logs/settings", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
    const settings = await g.access.getLogSettings();
    return c.json({
      settings: {
        auditRetentionDays: settings.auditRetentionDays,
        emailRetentionDays: settings.emailRetentionDays,
        lastPurgedAt: settings.lastPurgedAt?.toISOString() ?? null,
      },
    });
  });

  app.post("/api/admin/logs/settings", async (c) => {
    const g = await guard(c, true, "accounts.audit.export");
    if ("error" in g) return g.error;
    const b = await body(c);
    const settings = await g.access.setLogSettings(
      {
        ...(b.auditRetentionDays != null ? { auditRetentionDays: Number(b.auditRetentionDays) } : {}),
        ...(b.emailRetentionDays != null ? { emailRetentionDays: Number(b.emailRetentionDays) } : {}),
      },
      g.user.id,
    );
    await log(c, g.access, g.user, "logs.retention_updated", "log_settings", {
      auditRetentionDays: settings.auditRetentionDays,
      emailRetentionDays: settings.emailRetentionDays,
    });
    return c.json({
      settings: {
        auditRetentionDays: settings.auditRetentionDays,
        emailRetentionDays: settings.emailRetentionDays,
        lastPurgedAt: settings.lastPurgedAt?.toISOString() ?? null,
      },
    });
  });

  app.get("/api/admin/summary", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const perms = g.effective.permissionsClaim ?? g.effective.permissions;
    const out: {
      usersTotal?: number;
      pendingInvites?: number;
      invites?: ReturnType<typeof publicInvite>[];
      emails?: ReturnType<typeof publicEmail>[];
      audit?: { action: string; actorEmail: string | null; target: string | null; createdAt: string }[];
    } = {};
    const jobs: Promise<void>[] = [];
    if (hasKey(perms, "accounts.users.view")) {
      jobs.push(
        (async () => {
          const directory = await g.access.listDirectoryUsers?.({
            q: "",
            offset: 0,
            limit: 1,
            status: "all",
          });
          if (directory) {
            out.usersTotal = directory.total;
            return;
          }
          const result = await g.auth.api.listUsers({
            headers: c.req.raw.headers,
            query: { limit: 1, offset: 0 },
          });
          const listed = result as { total?: number; users?: unknown[] } | null;
          out.usersTotal = listed?.total ?? listed?.users?.length ?? 0;
        })(),
      );
    }
    if (hasKey(perms, "accounts.invites.view")) {
      jobs.push(
        (async () => {
          const [invites, pending] = await Promise.all([
            g.access.listInvites(5),
            g.access.countPendingInvites(),
          ]);
          out.invites = invites.map(publicInvite);
          out.pendingInvites = pending;
        })(),
      );
    }
    if (hasKey(perms, "accounts.email_log.view")) {
      jobs.push(
        (async () => {
          out.emails = (await g.access.listEmails(5)).map(publicEmail);
        })(),
      );
    }
    if (hasKey(perms, "accounts.audit.view")) {
      jobs.push(
        (async () => {
          out.audit = (await g.access.listAudit(5)).map((r) => ({
            action: r.action,
            actorEmail: r.actorEmail,
            target: r.target ?? null,
            createdAt: r.createdAt.toISOString(),
          }));
        })(),
      );
    }
    await Promise.all(jobs);
    return c.json(out);
  });

  app.get("/api/admin/me", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    void maybeSendInviteReminders(c.env, g.access, deps.fetch, {
      actorEmail: g.user.email,
    });
    const perms = g.effective.permissionsClaim ?? g.effective.permissions;
    const level = actorAccessLevel(g.effective);
    return c.json({
      user: { id: g.user.id, email: g.user.email, name: g.user.name, role: g.user.role ?? "user" },
      ...g.effective,
      accessLevels: ACCESS_LEVEL_IDS.map((id) => ({
        id,
        name: ACCESS_LEVELS[id].name,
        description: ACCESS_LEVELS[id].description,
        summary: ACCESS_LEVELS[id].summary,
        rank: ACCESS_LEVELS[id].rank,
        assignable:
          id === "owner"
            ? g.effective.owner || g.effective.alwaysOwner
            : Boolean(level && ACCESS_LEVELS[level].rank > ACCESS_LEVELS[id].rank),
      })),
      can: {
        invitesView: hasKey(perms, "accounts.invites.view"),
        invitesSend: hasKey(perms, "accounts.invites.send"),
        invitesRevoke: hasKey(perms, "accounts.invites.revoke"),
        usersView: hasKey(perms, "accounts.users.view"),
        usersDisable: hasKey(perms, USERS_DISABLE_PERMISSION),
        /** @deprecated Prefer usersDisable; kept so older admin tabs keep working briefly. */
        usersManage: hasKey(perms, USERS_DISABLE_PERMISSION),
        usersStaff: hasKey(perms, "accounts.users.staff"),
        usersRoles: hasKey(perms, "accounts.users.roles"),
        domains: hasKey(perms, "accounts.domains.manage"),
        audit: hasKey(perms, "accounts.audit.view"),
        auditExport: hasKey(perms, "accounts.audit.export"),
        emailsView: hasKey(perms, "accounts.email_log.view"),
        emailsRefresh: hasKey(perms, "accounts.email_log.refresh"),
        emailsExport: hasKey(perms, "accounts.email_log.export"),
        rolesManage: hasKey(perms, "accounts.roles.manage"),
        apiKeysManage: hasKey(perms, "api_keys.manage"),
        onboardingManage: hasKey(perms, "accounts.onboarding.manage"),
        orgsView: hasKey(perms, "accounts.orgs.view"),
        orgsManage: hasKey(perms, "accounts.orgs.manage"),
        orgsMembers: hasKey(perms, "accounts.orgs.members"),
        orgsEntitlements: hasKey(perms, "accounts.orgs.entitlements"),
        orgsSupport: hasKey(perms, "accounts.orgs.support"),
      },
    });
  });

  // ---- onboarding settings (Admin)
  app.get("/api/admin/onboarding", async (c) => {
    const g = await guard(c, false, "accounts.onboarding.manage");
    if ("error" in g) return g.error;
    const settings = await g.access.getOnboardingSettings();
    return c.json({ settings: publicOnboardingSettings(settings) });
  });

  app.post("/api/admin/onboarding", async (c) => {
    const g = await guard(c, true, "accounts.onboarding.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const patch = parseOnboardingPatch(b);
    const settings = await g.access.updateOnboardingSettings(patch, g.user.id);
    await log(c, g.access, g.user, "onboarding.updated", "onboarding", {
      patch: Object.keys(patch),
    });
    return c.json({ settings: publicOnboardingSettings(settings) });
  });

  app.post("/api/admin/onboarding/test-welcome", async (c) => {
    const g = await guard(c, true, "accounts.onboarding.manage");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env))
      return c.json({ error: "EMAIL_DISABLED", message: "Email sending isn't configured." }, 503);
    try {
      await sendTestWelcomeEmail(c.env, g.access, deps.fetch, {
        id: g.user.id,
        email: g.user.email,
        name: g.user.name || null,
      });
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "The test email didn't send." }, 502);
    }
    await log(c, g.access, g.user, "onboarding.test_welcome", g.user.email, { via: "admin" });
    return c.json({ ok: true, to: g.user.email });
  });

  app.get("/api/admin/catalogue", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    return c.json({ groups: permissionGroups() });
  });

  app.get("/api/admin/roles", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    return c.json({ roles: await g.access.listRoles({ sync: false }) });
  });

  app.post("/api/admin/roles", async (c) => {
    const g = await guard(c, true, "accounts.roles.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const name = parseRoleName(b.name);
    if (!name) return c.json({ error: "INVALID_NAME", message: "Enter a role name." }, 400);
    const permissions = parsePermissionList(b.permissions);
    if (!permissions)
      return c.json(
        { error: "INVALID_PERMISSIONS", message: "Choose permissions from the catalogue." },
        400,
      );
    const description =
      String(b.description ?? "")
        .trim()
        .slice(0, 240) || null;
    const role = await g.access.createRole({ name, description, permissions });
    if (isRbacError(role)) return c.json({ error: "CONFLICT", message: role.error }, 409);
    await log(c, g.access, g.user, "role.created", role.name, { roleId: role.id, permissions });
    return c.json({ role }, 201);
  });

  app.post("/api/admin/roles/:id", async (c) => {
    const g = await guard(c, true, "accounts.roles.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const patch: { name?: string; description?: string | null; permissions?: string[] } = {};
    if (b.name != null) {
      const name = parseRoleName(b.name);
      if (!name) return c.json({ error: "INVALID_NAME", message: "Enter a role name." }, 400);
      patch.name = name;
    }
    if (b.description !== undefined)
      patch.description =
        String(b.description ?? "")
          .trim()
          .slice(0, 240) || null;
    if (b.permissions !== undefined) {
      const permissions = parsePermissionList(b.permissions);
      if (!permissions)
        return c.json(
          { error: "INVALID_PERMISSIONS", message: "Choose permissions from the catalogue." },
          400,
        );
      patch.permissions = permissions;
    }
    const role = await g.access.updateRole(c.req.param("id"), patch);
    if (role == null) return c.json({ error: "NOT_FOUND" }, 404);
    if (isRbacError(role)) return c.json({ error: "CONFLICT", message: role.error }, 409);
    await log(c, g.access, g.user, "role.updated", role.name, { roleId: role.id, ...patch });
    return c.json({ role });
  });

  app.post("/api/admin/roles/:id/delete", async (c) => {
    const g = await guard(c, true, "accounts.roles.manage");
    if ("error" in g) return g.error;
    const existing = await g.access.getRole(c.req.param("id"));
    const result = await g.access.deleteRole(c.req.param("id"));
    if (isRbacError(result)) {
      const status = result.error === "Role not found." ? 404 : 400;
      return c.json({ error: "CONFLICT", message: result.error }, status);
    }
    await log(c, g.access, g.user, "role.deleted", existing?.name ?? c.req.param("id"), {
      roleId: c.req.param("id"),
    });
    return c.json({ ok: true });
  });

  app.post("/api/admin/users/:id/roles", async (c) => {
    const g = await guard(c, true, "accounts.users.roles");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const accessLevel = parseAccessLevel(b.accessLevel ?? b.access_level);
    let next = parseRoleIds(b.roleIds ?? b.roles);
    if (!next && !accessLevel)
      return c.json(
        { error: "INVALID_ROLES", message: "Send a list of role ids or an accessLevel." },
        400,
      );
    const previous = await g.access.getUserRoleIds(userId);
    if (!next) next = [...previous];
    if (accessLevel) next = withAccessLevel(next, accessLevel);
    const known = new Set((await g.access.listRoles()).map((r) => r.id));
    if (next.some((id) => !known.has(id)))
      return c.json({ error: "INVALID_ROLES", message: "One of those roles doesn't exist." }, 400);
    const actorOwner = actorIsOwner({
      ...g.effective,
      effective: g.effective.permissionsClaim ?? g.effective.permissions,
    });
    const actorAdmin = actorIsFullAdmin({
      ...g.effective,
      effective: g.effective.permissionsClaim ?? g.effective.permissions,
    });
    const prevForGuard =
      previous.includes("admin") ||
      previous.includes("owner") ||
      (target as { role?: string }).role === "admin"
        ? [
            ...new Set([
              ...previous,
              ...((target as { role?: string }).role === "admin" ? ["admin"] : []),
            ]),
          ]
        : previous;
    if ((await g.access.orgs.getPrincipal(userId)) === "external") {
      return c.json(
        {
          error: "EXTERNAL_ACCOUNT",
          message: "External accounts use organisation roles, not staff access levels.",
        },
        400,
      );
    }
    const blocked = guardRoleAssignment({
      email: target.email,
      nextRoleIds: next,
      previousRoleIds: prevForGuard,
      adminCount: await g.access.countAdmins(),
      ownerCount: await g.access.countOwners(),
      actorIsAdmin: actorAdmin,
      actorIsOwner: actorOwner,
      actorLevel: actorAccessLevel(g.effective),
    });
    if (blocked) return c.json({ error: "PROTECTED", message: blocked.error }, 400);
    await g.access.setUserRoleIds(userId, next);
    await log(c, g.access, g.user, "roles.updated", target.email, {
      userId,
      from: previous,
      to: next,
      accessLevel: accessLevel ?? primaryAccessLevel(next),
    });
    const effective = await g.access.effectivePermissions(userId, {
      email: target.email,
      legacyAdmin: next.includes("admin") || next.includes("owner"),
    });
    return c.json({ ok: true, ...effective, roleIds: next });
  });

  app.post("/api/admin/users/:id/overrides", async (c) => {
    const g = await guard(c, true, "accounts.users.roles");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    if ((await g.access.orgs.getPrincipal(userId)) === "external") {
      return c.json(
        {
          error: "EXTERNAL_ACCOUNT",
          message: "External accounts use organisation roles, not staff access levels.",
        },
        400,
      );
    }
    if (isAlwaysOwnerEmail(target.email)) {
      return c.json(
        { error: "PROTECTED", message: "Don't add overrides on an always-owner account." },
        400,
      );
    }
    const b = await body(c);
    if (!isPermissionKey(b.permission))
      return c.json(
        { error: "INVALID_PERMISSION", message: "Choose a permission from the catalogue." },
        400,
      );
    const effect = parseEffect(b.effect);
    if (!effect) return c.json({ error: "INVALID_EFFECT", message: "Choose grant or deny." }, 400);
    const reason = parseReason(b.reason);
    await g.access.setOverride(userId, { permission: b.permission, effect, reason });
    await log(c, g.access, g.user, "override.set", target.email, {
      userId,
      permission: b.permission,
      effect,
      reason,
    });
    const effective = await g.access.effectivePermissions(userId, {
      email: target.email,
      legacyAdmin: (target as { role?: string }).role === "admin",
    });
    return c.json({ ok: true, ...effective });
  });

  app.post("/api/admin/users/:id/overrides/delete", async (c) => {
    const g = await guard(c, true, "accounts.users.roles");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    if (!isPermissionKey(b.permission)) return c.json({ error: "INVALID_PERMISSION" }, 400);
    await g.access.deleteOverride(userId, b.permission);
    await log(c, g.access, g.user, "override.deleted", target.email, {
      userId,
      permission: b.permission,
    });
    const effective = await g.access.effectivePermissions(userId, {
      email: target.email,
      legacyAdmin: (target as { role?: string }).role === "admin",
    });
    return c.json({ ok: true, ...effective });
  });
  const keysFor = (env: Env) => (deps.keys ? deps.keys(env) : neonKeyStore(env));

  // ---- API keys (Admin only: api_keys.manage). Plaintext returned once on create/rotate.
  app.get("/api/admin/keys/apps", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    return c.json({ apps: APP_IDS });
  });

  app.get("/api/admin/keys", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    const appFilter = c.req.query("app")?.trim();
    if (appFilter && !isAppId(appFilter)) return c.json({ error: "INVALID_APP" }, 400);
    const rows = await keysFor(c.env).list(appFilter || undefined);
    return c.json({ keys: rows.map((r) => toPublicKey(r)) });
  });

  app.get("/api/admin/keys/audit", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    const appFilter = c.req.query("app")?.trim();
    if (appFilter && !isAppId(appFilter)) return c.json({ error: "INVALID_APP" }, 400);
    const entries = await keysFor(c.env).listAudit(appFilter || undefined, 100);
    return c.json({
      audit: entries.map((e) => ({
        id: e.id,
        keyId: e.keyId,
        app: e.app,
        action: e.action,
        actor: e.actor,
        detail: e.detail,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  });

  app.post("/api/admin/keys", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const appId = String(b.app ?? "").trim();
    if (!isAppId(appId))
      return c.json({ error: "INVALID_APP", message: "Choose an app from the registry." }, 400);
    const label = String(b.label ?? "analytics")
      .trim()
      .slice(0, 80);
    const { record, plaintext } = await createApiKey(keysFor(c.env), {
      app: appId,
      label,
      createdBy: g.user.email,
    });
    await log(c, g.access, g.user, "api_key.created", appId, {
      keyId: record.id,
      prefix: record.keyPrefix,
    });
    return c.json({ key: toPublicKey(record), secret: plaintext }, 201);
  });

  app.post("/api/admin/keys/:id/rotate", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const store = keysFor(c.env);
    const existing = await store.getById(c.req.param("id"));
    if (!existing || existing.revokedAt) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const overlapHours = Number(b.overlapHours ?? 24);
    const { record, plaintext, retiring } = await rotateApiKey(store, {
      app: existing.app,
      label: existing.label,
      createdBy: g.user.email,
      overlapHours: Number.isFinite(overlapHours) ? overlapHours : 24,
      keyId: existing.id,
    });
    await log(c, g.access, g.user, "api_key.rotated", existing.app, {
      keyId: record.id,
      retiring: retiring.map((k) => k.id),
      prefix: record.keyPrefix,
    });
    return c.json({
      key: toPublicKey(record),
      secret: plaintext,
      retiring: retiring.map((k) => toPublicKey(k)),
    });
  });

  app.post("/api/admin/keys/:id/revoke", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const row = await revokeApiKey(keysFor(c.env), { id: c.req.param("id"), actor: g.user.email });
    if (!row)
      return c.json({ error: "NOT_FOUND", message: "Key already revoked or unknown." }, 404);
    await log(c, g.access, g.user, "api_key.revoked", row.app, {
      keyId: row.id,
      prefix: row.keyPrefix,
    });
    return c.json({ key: toPublicKey(row) });
  });

  function publicOrg(org: OrgDetail) {
    return {
      ...org,
      createdAt: org.createdAt.toISOString(),
      domains: org.domains.map((domain) => ({
        domain: domain.domain,
        verifiedAt: domain.verifiedAt?.toISOString() ?? null,
      })),
      entitlements: org.entitlements.map((entitlement) => ({
        ...entitlement,
        startsAt: entitlement.startsAt?.toISOString() ?? null,
        endsAt: entitlement.endsAt?.toISOString() ?? null,
      })),
      members: org.members.map((member) => ({
        ...member,
        createdAt: member.createdAt.toISOString(),
      })),
      invites: org.invites.map((invite) => ({
        ...invite,
        expiresAt: invite.expiresAt.toISOString(),
      })),
    };
  }

  function orgError(c: C, error: unknown) {
    if (!isOrgRuleError(error)) throw error;
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "SEAT_LIMIT" ? 409 : 400;
    return c.json({ error: error.code, message: error.message }, status);
  }

  async function inviteToOrg(
    c: C,
    g: { access: AccessStore; auth: Auth; user: SessionUser },
    organisationId: string,
    email: string,
    name: string | null,
    role: "owner" | "admin" | "member",
  ) {
    const ctx = await g.auth.$context;
    const account = (await ctx.internalAdapter.findUserByEmail(email))?.user;
    if (account) {
      const principal = await g.access.orgs.getPrincipal(account.id);
      if (principal === "employee") {
        return {
          error: c.json(
            {
              error: "EMPLOYEE_ACCOUNT",
              message:
                "This person already has a LifeSmart staff account. Open a support session instead of inviting them into the organisation.",
            },
            409,
          ),
        };
      }
      await g.access.orgs.addMember(organisationId, account.id, role, g.user.id);
      await g.access.orgs.setActive(account.id, organisationId, null).catch(() => undefined);
      await log(c, g.access, g.user, "org.member.added", email, {
        organisationId,
        userId: account.id,
        role,
      });
      return { member: { userId: account.id, email, role } };
    }
    await g.access.orgs.assertCapacity(organisationId);
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.createInvite({
      email,
      name,
      invitedBy: g.user.id,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + ttl * 1000),
      organisationId,
      orgRole: role,
      principal: "external",
    });
    await log(c, g.access, g.user, "org.invite.created", email, {
      organisationId,
      inviteId: invite.id,
      role,
    });
    let emailed = false;
    if (emailEnabled(c.env)) {
      try {
        await send(c, g.access, g.user, email, name, token, invite.id);
        emailed = true;
      } catch {
        return {
          error: c.json(
            {
              error: "EMAIL_FAILED",
              message: "The invite is saved, but the email didn't send. Try again.",
              invite: publicInvite(invite),
            },
            502,
          ),
        };
      }
    }
    return { invite: publicInvite(invite), emailed };
  }

  app.get("/api/admin/orgs/tools", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    return c.json({
      tools: TENANT_TOOLS.map((tool) => ({ id: tool.id, name: tool.name })),
    });
  });

  app.get("/api/admin/orgs", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    const orgs = await g.access.orgs.list(c.req.query("q") ?? "");
    return c.json({
      organisations: orgs.map((org) => ({ ...org, createdAt: org.createdAt.toISOString() })),
    });
  });

  app.post("/api/admin/orgs", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const domains = Array.isArray(b.domains)
      ? b.domains.map((domain) => String(domain))
      : String(b.domains ?? "")
          .split(/[,\s]+/)
          .map((domain) => domain.trim())
          .filter(Boolean);
    const entitlements = Array.isArray(b.entitlements)
      ? (b.entitlements as EntitlementInput[])
      : String(b.tools ?? "")
          .split(/[,\s]+/)
          .map((toolId) => toolId.trim())
          .filter(Boolean)
          .map((toolId) => ({
            toolId,
            status: typeof b.toolStatus === "string" ? b.toolStatus : "active",
            seats: (b.seats as number | string | null) ?? null,
          }));
    const input: CreateOrgInput = {
      name: String(b.name ?? ""),
      kind: String(b.kind ?? ""),
      slug: typeof b.slug === "string" ? b.slug : null,
      parentId: typeof b.parentId === "string" ? b.parentId : null,
      signupPolicy: typeof b.signupPolicy === "string" ? b.signupPolicy : "invite",
      country: typeof b.country === "string" ? b.country : null,
      notes: typeof b.notes === "string" ? b.notes : null,
      domains,
      entitlements,
    };
    let org: OrgDetail;
    try {
      org = await g.access.orgs.create(input);
    } catch (error) {
      return orgError(c, error);
    }
    await log(c, g.access, g.user, "org.created", org.slug, {
      organisationId: org.id,
      kind: org.kind,
      domains: org.domains.map((domain) => domain.domain),
      tools: org.entitlements.map((entitlement) => entitlement.toolId),
    });
    const first = b.firstUser;
    const firstUser =
      first && typeof first === "object" ? (first as Record<string, unknown>) : null;
    if (firstUser && typeof firstUser.email === "string" && firstUser.email.trim()) {
      const email = normalizeEmail(firstUser.email);
      const role = isOrgRole(String(firstUser.role ?? "owner")) ? String(firstUser.role) : "owner";
      if (!isOrgRole(role)) {
        return c.json({ organisation: publicOrg(org), error: "INVALID_ROLE" }, 400);
      }
      try {
        const invited = await inviteToOrg(
          c,
          g,
          org.id,
          email,
          String(firstUser.name ?? "")
            .trim()
            .slice(0, 100) || null,
          role,
        );
        if ("error" in invited && invited.error) return invited.error;
        const saved = (await g.access.orgs.get(org.id)) ?? org;
        return c.json({ organisation: publicOrg(saved), ...invited }, 201);
      } catch (error) {
        return orgError(c, error);
      }
    }
    return c.json({ organisation: publicOrg(org) }, 201);
  });

  app.get("/api/admin/orgs/:id", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    const org = await g.access.orgs.get(c.req.param("id"));
    if (!org) return c.json({ error: "NOT_FOUND" }, 404);
    const audit = (
      await g.access.listAuditPage({
        q: "",
        actor: "",
        action: "",
        target: org.id,
        from: null,
        to: null,
        cursor: null,
        limit: 50,
      })
    ).rows.filter(
      (entry) =>
        entry.target === org.id ||
        entry.target === org.slug ||
        entry.detail?.organisationId === org.id,
    );
    return c.json({
      organisation: publicOrg(org),
      audit: audit.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })),
    });
  });

  async function updateOrg(c: C) {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    try {
      const org = await g.access.orgs.update(c.req.param("id") ?? "", {
        ...(typeof b.name === "string" ? { name: b.name } : {}),
        ...(typeof b.kind === "string" ? { kind: b.kind } : {}),
        ...(typeof b.signupPolicy === "string" ? { signupPolicy: b.signupPolicy } : {}),
        ...(b.parentId === null || typeof b.parentId === "string" ? { parentId: b.parentId } : {}),
        ...(b.country === null || typeof b.country === "string" ? { country: b.country } : {}),
        ...(b.notes === null || typeof b.notes === "string" ? { notes: b.notes } : {}),
      });
      await log(c, g.access, g.user, "org.updated", org.slug, { organisationId: org.id });
      return c.json({ organisation: publicOrg(org) });
    } catch (error) {
      return orgError(c, error);
    }
  }
  app.patch("/api/admin/orgs/:id", updateOrg);
  app.post("/api/admin/orgs/:id", updateOrg);

  app.post("/api/admin/orgs/:id/suspend", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    try {
      const org = await g.access.orgs.setStatus(c.req.param("id"), "suspended");
      await log(c, g.access, g.user, "org.suspended", org.slug, { organisationId: org.id });
      return c.json({ organisation: publicOrg(org) });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/activate", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    try {
      const org = await g.access.orgs.setStatus(c.req.param("id"), "active");
      await log(c, g.access, g.user, "org.activated", org.slug, { organisationId: org.id });
      return c.json({ organisation: publicOrg(org) });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/domains", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    try {
      await g.access.orgs.addDomain(c.req.param("id"), String(b.domain ?? ""));
      await log(c, g.access, g.user, "org.domain.added", String(b.domain ?? ""), {
        organisationId: c.req.param("id"),
      });
      return c.json({ organisation: publicOrg((await g.access.orgs.get(c.req.param("id")))!) });
    } catch (error) {
      return orgError(c, error);
    }
  });

  async function removeOrgDomain(c: C) {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const domain = decodeURIComponent(c.req.param("domain") ?? "");
    const removed = await g.access.orgs.removeDomain(c.req.param("id") ?? "", domain);
    if (!removed) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "org.domain.removed", domain, {
      organisationId: c.req.param("id"),
    });
    return c.json({ ok: true });
  }
  app.post("/api/admin/orgs/:id/domains/:domain/remove", removeOrgDomain);
  app.delete("/api/admin/orgs/:id/domains/:domain", removeOrgDomain);

  async function saveEntitlement(c: C) {
    const g = await guard(c, true, "accounts.orgs.entitlements");
    if ("error" in g) return g.error;
    const b = await body(c);
    try {
      await g.access.orgs.upsertEntitlement(c.req.param("id") ?? "", {
        toolId: String(b.toolId ?? c.req.param("toolId") ?? ""),
        status: typeof b.status === "string" ? b.status : "active",
        seats: (b.seats as number | string | null) ?? null,
        startsAt: typeof b.startsAt === "string" ? b.startsAt : null,
        endsAt: typeof b.endsAt === "string" ? b.endsAt : null,
      });
      await log(c, g.access, g.user, "org.entitlement.saved", String(b.toolId ?? ""), {
        organisationId: c.req.param("id"),
        status: b.status ?? "active",
      });
      const saved = await g.access.orgs.get(c.req.param("id") ?? "");
      if (!saved) return c.json({ error: "NOT_FOUND" }, 404);
      return c.json({ organisation: publicOrg(saved) });
    } catch (error) {
      return orgError(c, error);
    }
  }
  app.post("/api/admin/orgs/:id/entitlements", saveEntitlement);
  app.patch("/api/admin/orgs/:id/entitlements", saveEntitlement);
  app.patch("/api/admin/orgs/:id/entitlements/:toolId", saveEntitlement);

  async function deleteEntitlement(c: C) {
    const g = await guard(c, true, "accounts.orgs.entitlements");
    if ("error" in g) return g.error;
    const b = await body(c);
    const toolId = c.req.param("toolId") || String(b.toolId ?? "");
    const removed = await g.access.orgs.removeEntitlement(c.req.param("id") ?? "", toolId);
    if (!removed) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "org.entitlement.removed", toolId, {
      organisationId: c.req.param("id"),
    });
    return c.json({ ok: true });
  }
  app.post("/api/admin/orgs/:id/entitlements/remove", deleteEntitlement);
  app.delete("/api/admin/orgs/:id/entitlements/:toolId", deleteEntitlement);

  app.get("/api/admin/orgs/:id/members", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    try {
      const members = await g.access.orgs.listMembers(c.req.param("id"));
      return c.json({
        members: members.map((member) => ({
          ...member,
          createdAt: member.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/members", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    const role = String(b.role ?? "member");
    if (!isOrgRole(role)) {
      return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
    }
    const ctx = await g.auth.$context;
    const account = (await ctx.internalAdapter.findUserByEmail(email))?.user;
    if (!account) {
      return c.json(
        { error: "NOT_FOUND", message: "No account with that email yet. Send an invite instead." },
        404,
      );
    }
    if ((await g.access.orgs.getPrincipal(account.id)) === "employee") {
      return c.json(
        {
          error: "EMPLOYEE_ACCOUNT",
          message:
            "This person already has a LifeSmart staff account. Open a support session instead of adding them.",
        },
        409,
      );
    }
    try {
      await g.access.orgs.addMember(c.req.param("id") ?? "", account.id, role, g.user.id);
      await log(c, g.access, g.user, "org.member.added", email, {
        organisationId: c.req.param("id"),
        userId: account.id,
        role,
      });
      return c.json({ ok: true });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/members/:userId", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const userId = c.req.param("userId");
    try {
      if (b.remove === true) {
        const removed = await g.access.orgs.removeMember(c.req.param("id"), userId);
        if (!removed) return c.json({ error: "NOT_FOUND" }, 404);
        await log(c, g.access, g.user, "org.member.removed", userId, {
          organisationId: c.req.param("id"),
        });
        return c.json({ ok: true });
      }
      const role = String(b.role ?? "");
      if (!isOrgRole(role)) {
        return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
      }
      await g.access.orgs.setMemberRole(c.req.param("id"), userId, role);
      await log(c, g.access, g.user, "org.member.role", userId, {
        organisationId: c.req.param("id"),
        role,
      });
      return c.json({ ok: true });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/invites", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    if (!isEmail(email)) {
      return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    }
    const role = String(b.role ?? "member");
    if (!isOrgRole(role)) {
      return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
    }
    const org = await g.access.orgs.get(c.req.param("id"));
    if (!org) return c.json({ error: "NOT_FOUND" }, 404);
    try {
      const invited = await inviteToOrg(
        c,
        g,
        org.id,
        email,
        String(b.name ?? "")
          .trim()
          .slice(0, 100) || null,
        role,
      );
      if ("error" in invited && invited.error) return invited.error;
      return c.json(invited, 201);
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/support", async (c) => {
    const g = await guard(c, true, "accounts.orgs.support");
    if ("error" in g) return g.error;
    const b = await body(c);
    const session = await g.auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    try {
      const opened = await g.access.orgs.openSupport({
        organisationId: c.req.param("id"),
        userId: g.user.id,
        reason: typeof b.reason === "string" ? b.reason : null,
        sessionId: session?.session.id ?? null,
        hours: typeof b.hours === "number" ? b.hours : 8,
      });
      await log(c, g.access, g.user, "org.support.opened", c.req.param("id"), {
        supportId: opened.id,
        reason: b.reason ?? null,
      });
      return c.json({ support: { id: opened.id, expiresAt: opened.expiresAt.toISOString() } });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/support/close", async (c) => {
    const g = await guard(c, true, "accounts.orgs.support");
    if ("error" in g) return g.error;
    const session = await g.auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    await g.access.orgs.closeSupport(g.user.id, session?.session.id ?? null);
    await log(c, g.access, g.user, "org.support.closed", g.user.email, {});
    return c.json({ ok: true });
  });
}

import type { AdminApp, AdminRouteCtx } from "./context";

import type { EmployeeType } from "../staff";
import {
  hashInviteToken,
  inviteStatus,
  inviteUrl,
  isEmail,
  newInviteToken,
  normalizeEmail,
} from "../access";
import type { SessionUser } from "./context";
import type { Env } from "../env";
import { neonKeyStore } from "../keys";
import { evaluateMfa, factorsFor, mfaRequired, resetFactors } from "../mfa";
import { emailEnabled, sendAndLogMail } from "../email";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import {
  applyProfilePatch,
  loadPublicProfile,
  parseProfilePatch,
  persistProfilePatch,
} from "../profile";
import { parseEmployeeType, parseJobTitle } from "../staff";
import {
  actorAccessLevel,
  actorIsFullAdmin,
  actorIsOwner,
  guardRoleAssignment,
  isRbacError,
  parseAccessLevel,
  parseEffect,
  parseReason,
  parseRoleIds,
  withAccessLevel,
} from "../rbac";
import {
  ACCESS_LEVELS as PERM_ACCESS_LEVELS,
  isPermissionKey,
  isProtectedAdminEmail,
  isAlwaysOwnerEmail,
  evaluateEffectivePermissions,
  primaryAccessLevel,
  permissionsClaim,
  holdsAllPermissions,
} from "../../../../packages/permissions/src/index";
import {
  resolveDisableReason,
  revokeApiKeysCreatedBy,
  revokeOidcTokensForUser,
  USERS_DISABLE_PERMISSION,
} from "../disable-user";
import {
  cutStagingAccess,
  eligibleForStaffAccessGroup,
  restoreStagingAccess,
} from "../cloudflare-access";
import {
  deleteSessionById,
  listUserSessions,
  sessionAdapter,
  sessionPolicy,
  sweepIdleSessions,
  toPublicSession,
  usesAdminSessionPolicy,
} from "../sessions";


export function registerUserRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite, publicEmail } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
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

  app.get("/api/admin/users/:id", async (c) => {
    const g = await guard(c, false, "accounts.users.view");
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const staff = await g.access.getStaffProfile(userId);
    const [roleMap, roleRecords, overridesByUser] = await Promise.all([
      g.access.getUsersRoleIds([userId]),
      g.access.listRoles({ sync: false }),
      g.access.listOverridesForUsers([userId]),
    ]);
    const roleIds = roleMap.get(userId) ?? [];
    const overrides = overridesByUser.get(userId) ?? [];
    const roleName = new Map(roleRecords.map((r) => [r.id, r.name]));
    const permissionsByRole: Record<string, string[]> = {};
    for (const r of roleRecords) permissionsByRole[r.id] = r.permissions;
    const legacyAdmin = (target as { role?: string }).role === "admin";
    const alwaysOwner = isAlwaysOwnerEmail(target.email);
    const input = {
      roleIds,
      permissionsByRole,
      overrides,
      legacyAdmin,
      alwaysOwner,
      protectedAdmin: alwaysOwner,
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
    const created = target.createdAt ? new Date(target.createdAt) : new Date();
    const audit = (await g.access.listAudit(80)).filter(
      (row) => row.target === target.email || row.actorEmail === target.email,
    );
    return c.json({
      user: {
        id: target.id,
        email: target.email,
        name: target.name,
        role: (target as { role?: string }).role ?? "user",
        jobTitle: staff.jobTitle,
        employeeType: staff.employeeType,
        organisation: staff.organisation ?? null,
        roleIds,
        roles: roleIds.map((id) => ({ id, name: roleName.get(id) ?? id })),
        accessLevel: ranked[0] ?? null,
        owner,
        alwaysOwner,
        permissions,
        permissionsClaim: permissionsClaim(permissions, { owner }),
        overrides,
        disabled: Boolean((target as { banned?: boolean }).banned),
        emailVerified: Boolean((target as { emailVerified?: boolean }).emailVerified),
        createdAt: (Number.isNaN(created.getTime()) ? new Date() : created).toISOString(),
      },
      activity: audit.slice(0, 20).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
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
}

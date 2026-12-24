import type { AdminApp, AdminRouteCtx } from "./context";

import { maybeSendInviteReminders } from "../onboarding-flow";
import { ACCESS_LEVELS, ACCESS_LEVEL_IDS, actorAccessLevel, hasKey } from "../rbac";
import { USERS_DISABLE_PERMISSION } from "../disable-user";


export function registerMeRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite, publicEmail } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
  // ---- audit
  app.get("/api/admin/audit", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
    const rows = await g.access.listAudit(100);
    return c.json({ entries: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) });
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
        emailsView: hasKey(perms, "accounts.email_log.view"),
        emailsRefresh: hasKey(perms, "accounts.email_log.refresh"),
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

  app.get("/api/admin/home", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const perms = g.effective.permissionsClaim ?? g.effective.permissions;
    const pendingInvites = hasKey(perms, "accounts.invites.view")
      ? (await g.access.listInvites(200))
          .map(publicInvite)
          .filter((i) => i.status === "pending")
          .slice(0, 8)
      : [];
    const bouncedEmails = hasKey(perms, "accounts.email_log.view")
      ? (await g.access.listEmails(100))
          .map(publicEmail)
          .filter((e) => /bounce|fail|complain|suppress/i.test(e.status || ""))
          .slice(0, 8)
      : [];
    let usersWithoutRoles: { id: string; email: string; name: string }[] = [];
    if (hasKey(perms, "accounts.users.view")) {
      const directory = await g.access.listDirectoryUsers?.({
        q: "",
        offset: 0,
        limit: 200,
      });
      if (directory) {
        const roleMap = await g.access.getUsersRoleIds(directory.users.map((u) => u.id));
        usersWithoutRoles = directory.users
          .filter((u) => !(roleMap.get(u.id) ?? []).length)
          .slice(0, 8)
          .map((u) => ({ id: u.id, email: u.email, name: u.name }));
      } else {
        const result = await g.auth.api.listUsers({
          headers: c.req.raw.headers,
          query: { limit: 400, offset: 0 },
        });
        const raw = result?.users ?? [];
        const roleMap = await g.access.getUsersRoleIds(raw.map((u: { id: string }) => u.id));
        usersWithoutRoles = raw
          .filter((u: { id: string }) => !(roleMap.get(u.id) ?? []).length)
          .slice(0, 8)
          .map((u: { id: string; email: string; name: string }) => ({
            id: u.id,
            email: u.email,
            name: u.name,
          }));
      }
    }
    return c.json({
      pendingInvites,
      bouncedEmails,
      usersWithoutRoles,
      counts: {
        pendingInvites: pendingInvites.length,
        bouncedEmails: bouncedEmails.length,
        usersWithoutRoles: usersWithoutRoles.length,
      },
    });
  });
}

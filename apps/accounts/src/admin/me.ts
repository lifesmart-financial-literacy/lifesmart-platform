import type { AdminApp, AdminRouteCtx } from "./context";

import { ACCESS_LEVELS, ACCESS_LEVEL_IDS, actorAccessLevel, hasKey } from "../rbac";
import { USERS_DISABLE_PERMISSION } from "../disable-user";
import { auditCsv, filterSummary, parseAuditFilter } from "../log-query";
import { csvFile, publicAudit } from "./context";

export function registerMeRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { guard, log, body, publicInvite, publicEmail } = ctx;
  // ---- audit
  app.get("/api/admin/audit", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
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
        ...(b.auditRetentionDays != null
          ? { auditRetentionDays: Number(b.auditRetentionDays) }
          : {}),
        ...(b.emailRetentionDays != null
          ? { emailRetentionDays: Number(b.emailRetentionDays) }
          : {}),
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
      audit?: {
        action: string;
        actorEmail: string | null;
        target: string | null;
        createdAt: string;
      }[];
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
        emailsExport: hasKey(perms, "accounts.email_log.export"),
        auditExport: hasKey(perms, "accounts.audit.export"),
        rolesManage: hasKey(perms, "accounts.roles.manage"),
        apiKeysManage: hasKey(perms, "api_keys.manage"),
        onboardingManage: hasKey(perms, "accounts.onboarding.manage"),
        orgsView: hasKey(perms, "accounts.orgs.view"),
        orgsManage: hasKey(perms, "accounts.orgs.manage"),
        orgsMembers: hasKey(perms, "accounts.orgs.members"),
        orgsEntitlements: hasKey(perms, "accounts.orgs.entitlements"),
        orgsSupport: hasKey(perms, "accounts.orgs.support"),
        usersViewAs: hasKey(perms, "accounts.users.view_as"),
        usersExport: hasKey(perms, "accounts.users.export"),
        usersMfaReset: hasKey(perms, "accounts.users.mfa_reset"),
        support: hasKey(perms, "accounts.support.manage"),
        platform: hasKey(perms, "accounts.platform.manage"),
        clients: hasKey(perms, "accounts.clients.manage"),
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
        limit: 50,
        withoutLevel: true,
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

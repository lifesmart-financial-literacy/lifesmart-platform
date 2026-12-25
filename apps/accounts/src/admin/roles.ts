import type { AdminApp, AdminRouteCtx } from "./context";
import { everyUser } from "./context";

import { isRbacError, parsePermissionList, parseRoleName } from "../rbac";
import {
  permissionGroups,
  SENSITIVE_PERMISSIONS,
} from "../../../../packages/permissions/src/index";

export function registerRoleRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { guard, log, body } = ctx;
  app.get("/api/admin/catalogue", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const sensitive = new Set<string>(SENSITIVE_PERMISSIONS);
    return c.json({
      groups: permissionGroups().map((group) => ({
        ...group,
        permissions: group.permissions.map((x) => ({ ...x, sensitive: sensitive.has(x.key) })),
      })),
    });
  });

  app.get("/api/admin/roles", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const [roles, counts] = await Promise.all([
      g.access.listRoles({ sync: false }),
      g.access.countRoleMembers(),
    ]);
    return c.json({ roles: roles.map((r) => ({ ...r, memberCount: counts.get(r.id) ?? 0 })) });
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

  app.get("/api/admin/roles/:id", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const role = await g.access.getRole(c.req.param("id"));
    if (!role) return c.json({ error: "NOT_FOUND" }, 404);
    const directory = await g.access.listDirectoryUsers?.({
      q: "",
      offset: 0,
      limit: 200,
      role: role.id,
    });
    let members: { id: string; email: string; name: string }[] = [];
    if (directory) {
      members = directory.users.map((u) => ({ id: u.id, email: u.email, name: u.name }));
    } else {
      const raw = await everyUser(g.auth);
      const ids = raw.map((u: { id: string }) => u.id);
      const roleMap = await g.access.getUsersRoleIds(ids);
      members = raw
        .filter((u: { id: string }) => (roleMap.get(u.id) ?? []).includes(role.id))
        .map((u: { id: string; email: string; name: string }) => ({
          id: u.id,
          email: u.email,
          name: u.name,
        }));
    }
    const memberCount = (await g.access.countRoleMembers()).get(role.id) ?? 0;
    return c.json({ role: { ...role, memberCount }, members });
  });
}

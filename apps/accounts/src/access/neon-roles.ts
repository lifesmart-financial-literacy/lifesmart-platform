import { EMPTY_STAFF_PROFILE, type StaffProfile } from "../staff";
import { type NeonTools, type Part, type Row, provisionOnStore, rowToStaffProfile } from "./shared";
import { isAccessLevelId } from "../../../../packages/permissions/src/index";
import { joinsCustomerByDomain } from "../orgs";

async function loadRoles(
  sql: { query: (q: string, params?: unknown[]) => Promise<unknown> },
  id?: string,
) {
  const roles = (await sql.query(
    `SELECT r.*, ARRAY(SELECT permission FROM role_permission p WHERE p.role_id = r.id) AS permissions
     FROM role r ${id ? "WHERE r.id = $1" : ""} ORDER BY r.is_system DESC, r.name`,
    id ? [id] : [],
  )) as Row[];
  return roles.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    description: (r.description as string) ?? null,
    isSystem: Boolean(r.is_system),
    permissions: r.permissions as string[],
    createdAt: new Date(r.created_at as string),
    updatedAt: new Date((r.updated_at as string) ?? (r.created_at as string)),
  }));
}

/** What someone wrote on their profile, or else the organisations they belong to. */
const ORGANISATION = `coalesce(nullif(organisation, ''),
  (SELECT string_agg(o.name, ', ' ORDER BY o.name) FROM organisation_member m
   JOIN organisation o ON o.id = m.organisation_id
   WHERE m.user_id = "user".id AND o.kind <> 'internal'))`;

/** People, staff profiles, roles and what each person may do. */
export function neonRoles({
  sql,
  orgs,
}: NeonTools): Part<
  | "listDirectoryUsers"
  | "getStaffProfile"
  | "getStaffProfiles"
  | "setStaffProfile"
  | "ensureSystemRoles"
  | "listRoles"
  | "getRole"
  | "createRole"
  | "updateRole"
  | "deleteRole"
  | "getUserRoleIds"
  | "getUsersRoleIds"
  | "countRoleMembers"
  | "setUserRoleIds"
  | "getInviteRoleIds"
  | "getInvitesRoleIds"
  | "setInviteRoleIds"
  | "listOverrides"
  | "listOverridesForUsers"
  | "setOverride"
  | "deleteOverride"
  | "effectivePermissions"
  | "countAdmins"
  | "countOwners"
  | "applyAccessDefaults"
  | "emailForUser"
  | "provisionDomainOrganisation"
> {
  return {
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
                theme_preference, notify_email_product, notify_email_security,
                notify_email_invites, notify_email_weekly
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
           notify_email_invites = $9,
           notify_email_weekly = $10,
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
          profile.notifyEmailInvites,
          profile.notifyEmailWeekly,
        ],
      );
    },
    async ensureSystemRoles() {
      // Runs on every sign-in and token request (via applyAccessDefaults), and each query over
      // Neon HTTP is a Worker subrequest. Read the current state in one round trip and only
      // write what is out of date, in batched statements: the old one-row-per-query sync
      // made ~86 requests and broke the OIDC token endpoint with "Too many subrequests".
      const { SYSTEM_ROLE_IDS, SYSTEM_ROLES, PERMISSION_KEYS } =
        await import("../../../../packages/permissions/src/index");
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
    async countRoleMembers() {
      // The same people the directory lists, so the number and the list always agree.
      const rows = (await sql.query(
        `SELECT ur.role_id, COUNT(*)::int AS n FROM user_role ur
           JOIN "user" u ON u.id = ur.user_id GROUP BY ur.role_id`,
      )) as { role_id: string; n: number }[];
      return new Map(rows.map((r) => [r.role_id, r.n]));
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
      // Better Auth's own column, a copy of the level. It does not decide what anyone may do.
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
      } = await import("../../../../packages/permissions/src/index");
      const { externalEffective, employeeIdentity } = await import("../rbac");
      const resolution = await orgs.resolve(userId);
      if (resolution.principal === "external") return externalEffective(resolution);
      const [meta, roles, overrides] = await Promise.all([
        sql.query(
          `SELECT email, ARRAY(SELECT role_id FROM user_role WHERE user_id = u.id) AS role_ids
           FROM "user" u WHERE id = $1`,
          [userId],
        ) as Promise<Row[]>,
        loadRoles(sql),
        this.listOverrides(userId),
      ]);
      const email = opts?.email ?? (meta[0]?.email as string | undefined) ?? null;
      const alwaysOwner = isAlwaysOwnerEmail(email, undefined);
      const protectedAdmin = alwaysOwner;
      const roleIds = (meta[0]?.role_ids as string[] | undefined) ?? [];
      const permissionsByRole: Record<string, string[]> = {};
      for (const r of roles) permissionsByRole[r.id] = r.permissions;
      const input = {
        roleIds,
        permissionsByRole,
        overrides,
        alwaysOwner,
        protectedAdmin,
      };
      const permissions = evaluateEffectivePermissions(input);
      const owner = holdsAllPermissions(input) || roleIds.includes("owner");
      const candidates = [
        alwaysOwner || owner ? "owner" : null,
        primaryAccessLevel(roleIds),
      ].filter((id): id is keyof typeof ACCESS_LEVELS => Boolean(id));
      candidates.sort((a, b) => ACCESS_LEVELS[b].rank - ACCESS_LEVELS[a].rank);
      const accessLevel = candidates[0] ?? null;
      return {
        roleIds,
        roles: roles.filter((r) => roleIds.includes(r.id)).map((r) => ({ id: r.id, name: r.name })),
        overrides,
        permissions,
        permissionsClaim: permissionsClaim(permissions, { owner }),
        protectedAdmin,
        alwaysOwner,
        accessLevel,
        owner,
        ...employeeIdentity(resolution),
      };
    },
    async countAdmins() {
      const rows = (await sql.query(
        `SELECT COUNT(DISTINCT ur.user_id)::int AS n FROM user_role ur
         JOIN "user" u ON u.id = ur.user_id
         WHERE ur.role_id IN ('admin', 'owner') AND COALESCE(u.banned, false) = false`,
      )) as Row[];
      return (rows[0]?.n as number) ?? 0;
    },
    async countOwners() {
      const { ALWAYS_OWNER_EMAILS } = await import("../../../../packages/permissions/src/index");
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
        await import("../../../../packages/permissions/src/index");
      const { withAccessLevel } = await import("../rbac");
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

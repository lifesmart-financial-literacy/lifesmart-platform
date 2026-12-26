/** Access levels, the permissions in them, and who has which. */
import { z } from "zod";
import { change, list, one, viaList } from "../define";
import { f, McpFault, q, type Endpoint, type Fault } from "../types";

const category = "rbac" as const;
const USER = { id: q.id("The person, from admin_users_list.") };
const PROTECTED: Fault = {
  status: 400,
  code: "protected",
  why: "A permanent owner cannot lose a role, and the last owner cannot either.",
};
const CONFLICT: Fault = {
  status: 409,
  code: "conflict",
  why: "The name is taken, or a built-in access level cannot be changed like that.",
};

const accessGet: Endpoint = {
  ...one({
    name: "rbac_user_access_get",
    path: "/rbac/users/:id",
    category,
    summary: "What a person may do",
    description:
      "Their roles and exceptions, and the permissions these add up to. It is worked out by the same code every page asks.",
    when: "someone can do too much or too little.",
    not: "yourself. me_access_get is quicker.",
    input: USER,
    columns: {
      level: ["", f.textOr("Their highest access level.")],
      owner: ["", f.yes("Whether they may do everything.")],
      roleIds: ["", f.list("Roles they hold.")],
      permissions: ["", f.list("Every permission they have.")],
      exceptions: [
        "",
        z
          .array(
            z.object({
              permission: f.text("Which one."),
              effect: f.text("grant or deny."),
              reason: f.textOr("Why, in the words staff gave."),
            }),
          )
          .describe("Permissions added or taken away for this person alone."),
      ],
    },
    from: "",
    tables: [
      "user",
      "user_role",
      "role",
      "role_permission",
      "permission_override",
      "organisation_member",
    ],
    where: () => [],
    omits: "What each permission means, which rbac_permissions_list has.",
    covers: [],
    example: { id: "abc123", fields: ["level", "roleIds"] },
  }),
  cost: {
    tables: [
      "user",
      "user_role",
      "role",
      "role_permission",
      "permission_override",
      "organisation_member",
    ],
    columns: "The ones the answer is worked out from",
    rows: "Theirs, usually fewer than fifty",
  },
  async run({ sql, access }, { id }) {
    const [user] = await sql.query(`SELECT email FROM "user" WHERE id = $1`, [id]);
    if (!user) throw new McpFault(404, "not_found", "There is nobody with that id.");
    const [effective, exceptions] = await Promise.all([
      access.effectivePermissions(String(id), { email: String(user.email) }),
      sql.query(
        `SELECT permission, effect, reason FROM permission_override
         WHERE user_id = $1 ORDER BY permission LIMIT 100`,
        [id],
      ),
    ]);
    return {
      level: effective.accessLevel ?? null,
      owner: Boolean(effective.owner),
      roleIds: effective.roles.map((r) => r.id),
      permissions: effective.permissions,
      exceptions,
    };
  },
};

interface Group {
  label: string;
  permissions: { key: string; label?: string; name?: string; sensitive?: boolean }[];
}

export const roleEndpoints: Endpoint[] = [
  list({
    name: "rbac_roles_list",
    path: "/rbac/roles",
    category,
    summary: "Access levels and roles",
    description: "Every role: the six built-in access levels and any made here, by name.",
    when: "you need a role's id or want to see how many people have it.",
    not: "what a role may do. rbac_roles_get has its permissions.",
    columns: {
      id: ["r.id", f.text("The role.")],
      name: ["r.name", f.text("Its name.")],
      description: ["r.description", f.textOr("What it is for.")],
      isSystem: ["r.is_system", f.yes("Built in, so it cannot be removed.")],
      members: [
        "(SELECT count(*)::int FROM user_role ur WHERE ur.role_id = r.id)",
        f.num("How many people have it."),
      ],
      permissions: [
        "(SELECT count(*)::int FROM role_permission rp WHERE rp.role_id = r.id)",
        f.num("How many permissions it has."),
      ],
    },
    from: "role r",
    tables: ["role", "user_role", "role_permission"],
    order: { by: "r.name", type: "text" },
    key: "r.id",
    omits: "The permissions themselves, which are long.",
    covers: ["GET /api/admin/roles"],
  }),
  one({
    name: "rbac_roles_get",
    path: "/rbac/roles/:id",
    category,
    summary: "One role and its permissions",
    description: "The role and every permission in it.",
    when: "you are about to give or change a role.",
    not: "who has it. Use admin_users_list with level.",
    input: { id: q.id("From rbac_roles_list.") },
    columns: {
      id: ["r.id", f.text("The role.")],
      name: ["r.name", f.text("Its name.")],
      description: ["r.description", f.textOr("What it is for.")],
      isSystem: ["r.is_system", f.yes("Built in, so it cannot be removed.")],
      permissions: [
        "ARRAY(SELECT rp.permission FROM role_permission rp WHERE rp.role_id = r.id ORDER BY 1)",
        f.list("What it allows."),
      ],
      updatedAt: ["r.updated_at", f.time("When it last changed.")],
    },
    from: "role r",
    tables: ["role", "role_permission"],
    where: (i, p) => [`r.id = ${p(i.id)}`],
    omits: "The people who have it.",
    covers: ["GET /api/admin/roles/:id"],
    example: { id: "staff" },
  }),
  viaList({
    name: "rbac_permissions_list",
    path: "/rbac/permissions",
    route: "GET /api/admin/catalogue",
    category,
    summary: "Every permission there is",
    description: "Each permission's key, what it allows and whether it is a sensitive one.",
    when: "you are making a role or an exception and need the key.",
    not: "what someone has. See rbac_user_access_get.",
    tables: [],
    rows: "None. The list is in the code",
    covers: [],
    columns: {
      key: f.text("What to send."),
      label: f.text("Its name in the console."),
      group: f.text("The app or area it belongs to."),
      sensitive: f.yes("Whether limited roles may not have it unless somebody chooses to."),
    },
    rowsOf: (d) =>
      d.groups.flatMap((g: Group) =>
        g.permissions.map((x) => ({
          key: x.key,
          label: x.label ?? x.name ?? x.key,
          group: g.label,
          sensitive: x.sensitive,
        })),
      ),
  }),
  accessGet,
  change({
    name: "rbac_roles_create",
    path: "/rbac/roles",
    route: "POST /api/admin/roles",
    category,
    kind: "destructive",
    summary: "Make a role",
    description: "Adds a role with the permissions you choose. Nobody has it until it is given.",
    when: "no access level fits a group of people.",
    not: "one person. Make an exception with rbac_overrides_set.",
    input: {
      name: q.text("Its name.", 60),
      description: q.maybe("What it is for.", 300),
      permissions: q.ids("Keys from rbac_permissions_list.", 300),
    },
    output: { id: f.text("The new role.") },
    pick: (d) => ({ id: d.role.id }),
    tables: ["role", "role_permission"],
    effects: "Adds the role.",
    audit: ["role.created"],
    errors: [CONFLICT],
    example: { name: "Event helpers", permissions: ["accounts.users.view"] },
  }),
  change({
    name: "rbac_roles_update",
    path: "/rbac/roles/:id",
    route: "POST /api/admin/roles/:id",
    category,
    kind: "destructive",
    idempotent: true,
    summary: "Change a role",
    description:
      "Changes what you send. permissions replaces the whole list, so read the role first. Everyone with the role is affected at once.",
    when: "a group needs more or less than it has.",
    not: "one person.",
    input: {
      id: q.id("From rbac_roles_list."),
      name: q.maybe("A new name.", 60),
      description: q.maybe("What it is for.", 300),
      permissions: q.ids("The whole new list.", 300).optional(),
    },
    tables: ["role", "role_permission"],
    effects: "Changes the role for everybody who has it.",
    audit: ["role.updated"],
    errors: [CONFLICT],
    example: { description: "Helps at events" },
  }),
  change({
    name: "rbac_roles_delete",
    path: "/rbac/roles/:id/delete",
    route: "POST /api/admin/roles/:id/delete",
    category,
    kind: "destructive",
    summary: "Remove a role",
    description: "Deletes a role made here. People who had it lose what it gave them.",
    when: "nobody should have it any more.",
    not: "the six built-in levels. They stay.",
    input: { id: q.id("From rbac_roles_list.") },
    tables: ["role", "role_permission", "user_role", "invite_role"],
    effects: "Deletes the role and takes it from everyone.",
    audit: ["role.deleted"],
    errors: [CONFLICT],
  }),
  change({
    name: "rbac_user_roles_set",
    path: "/rbac/users/:id/roles",
    route: "POST /api/admin/users/:id/roles",
    category,
    kind: "destructive",
    idempotent: true,
    summary: "Set a person's roles",
    description:
      "Replaces every role they have with the ones you send. Send accessLevel to change only the built-in level. It counts from their next page.",
    when: "someone's job changes.",
    not: "one extra permission. See rbac_overrides_set.",
    input: {
      ...USER,
      roleIds: q.ids("Every role they should have.", 20).optional(),
      accessLevel: q.maybe("owner, admin, leadership, staff, intern or viewer.", 20),
    },
    tables: ["user_role", "role"],
    effects: "Replaces their roles. Apps are told.",
    audit: ["roles.updated"],
    errors: [
      {
        status: 400,
        code: "invalid_roles",
        why: "Neither roleIds nor accessLevel was sent, or one is unknown.",
      },
      PROTECTED,
    ],
    example: { accessLevel: "staff" },
  }),
  change({
    name: "rbac_overrides_set",
    path: "/rbac/users/:id/overrides",
    route: "POST /api/admin/users/:id/overrides",
    category,
    kind: "destructive",
    idempotent: true,
    sendReason: true,
    summary: "Make an exception for a person",
    description: "Gives or takes away one permission, whatever their roles say.",
    when: "one person needs something their role does not have, or must not have.",
    not: "a group. Change or make a role.",
    input: {
      ...USER,
      permission: q.text("A key from rbac_permissions_list.", 100),
      effect: q.pick("Give it or take it away.", ["grant", "deny"]),
    },
    tables: ["permission_override"],
    effects: "Adds or replaces the exception, with your reason.",
    audit: ["override.set"],
    errors: [
      { status: 400, code: "invalid_permission", why: "There is no such permission." },
      PROTECTED,
    ],
    example: { permission: "accounts.users.view", effect: "grant" },
  }),
  change({
    name: "rbac_overrides_remove",
    path: "/rbac/users/:id/overrides/:permission/remove",
    route: "POST /api/admin/users/:id/overrides/delete",
    category,
    kind: "destructive",
    idempotent: true,
    summary: "End an exception",
    description: "Takes an exception away, so their roles decide again.",
    when: "it is no longer needed.",
    not: "changing it. Setting it again replaces it.",
    input: { ...USER, permission: q.text("The permission.", 100) },
    tables: ["permission_override"],
    effects: "Deletes the exception.",
    audit: ["override.deleted"],
    errors: [{ status: 400, code: "invalid_permission", why: "There is no such permission." }],
    example: { permission: "accounts.users.view" },
  }),
];

/**
 * LifeSmart permission catalogue and effective-permission evaluation.
 *
 * Downstream apps should leave LIFESMART_PERMISSIONS_ENFORCED off until Humza
 * approves. When the flag is off, hasPermission() returns null and the app
 * keeps its existing local roles/gates. When it is on, use the `permissions`
 * claim from the OIDC ID token or userinfo (issued under the profile or
 * permissions scope). Teachers who only have a local app role and no claim
 * keep that local role — the flag only tightens LifeSmart staff paths when
 * a permissions claim is present.
 */

export const PERMISSIONS_CLAIM = "permissions";
export const PERMISSIONS_SCOPE = "permissions";
export const ENFORCEMENT_FLAG = "LIFESMART_PERMISSIONS_ENFORCED";

/** Accounts that must always keep the Admin role and full effective access. */
export const PROTECTED_ADMIN_EMAILS = ["humzab1711@hotmail.com"] as const;

export const SYSTEM_ROLE_IDS = ["admin", "leadership", "staff", "intern"] as const;
export type SystemRoleId = (typeof SYSTEM_ROLE_IDS)[number];

export type PermissionEffect = "grant" | "deny";

export type PermissionDef = {
  key: string;
  label: string;
  description: string;
  group: string;
  groupLabel: string;
};

export type PermissionOverride = {
  permission: string;
  effect: PermissionEffect;
  reason: string | null;
};

export const PERMISSIONS: PermissionDef[] = [
  // Accounts admin
  { group: "accounts", groupLabel: "Accounts", key: "accounts.users.view", label: "View users", description: "See the user list in the accounts admin." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.users.manage", label: "Disable or enable users", description: "Disable or re-enable a LifeSmart account." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.users.staff", label: "Edit staff profile", description: "Change job title and employee type." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.users.roles", label: "Assign roles and overrides", description: "Attach roles and per-person grants or denials." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.invites.view", label: "View invites", description: "See pending and accepted invites." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.invites.send", label: "Send invites", description: "Invite someone and resend a link." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.invites.revoke", label: "Revoke invites", description: "Invalidate a pending invite." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.domains.manage", label: "Manage allowed domains", description: "Add or remove email domains that may sign up without an invite." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.audit.view", label: "View audit log", description: "Read the accounts audit log." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.email_log.view", label: "View email log", description: "Read outbound accounts emails and their delivery status." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.email_log.refresh", label: "Refresh email status", description: "Pull the latest delivery status from Resend." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.roles.manage", label: "Manage roles", description: "Create, rename, edit and delete custom roles and their permission checklists." },
  { group: "accounts", groupLabel: "Accounts", key: "accounts.onboarding.manage", label: "Manage onboarding", description: "Turn staff onboarding features on or off and edit welcome resource links." },
  { group: "accounts", groupLabel: "Accounts", key: "api_keys.manage", label: "Manage API keys", description: "View, create, rotate and revoke Analytics API keys for every LifeSmart app." },

  // Buzzer (LifeSmart.live) — mirrors teacher vs staff vs admin gates in the Buzzer app
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.sessions.run", label: "Run sessions", description: "Host or run a live classroom session." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.staff.view", label: "View staff area", description: "Open the Buzzer staff dashboard (read-only)." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.staff.manage", label: "Manage staff area", description: "Make changes in the Buzzer staff dashboard (ops, release notes, team names)." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.access.manage", label: "Manage school access list", description: "Allow, pause or block teacher domains and access requests." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.schools.link", label: "Link schools", description: "Link teachers and staff-run classes to schools." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.schools.manage", label: "Manage schools", description: "Edit or merge school profiles." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.league.view", label: "View league", description: "See league standings and observations." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.league.manage", label: "Manage league", description: "Adjust league settings or entries." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.billing.manage", label: "Manage billing", description: "Open Buzzer billing and subscription tools." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.data.export", label: "Export data", description: "Export Buzzer data." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.analytics.view", label: "View analytics", description: "See staff analytics and usage." },
  { group: "buzzer", groupLabel: "Buzzer", key: "buzzer.accounts.roles", label: "Manage Buzzer account roles", description: "Change a Buzzer user's teacher/staff/admin role (staff admin)." },

  // Financial Quiz
  { group: "fq", groupLabel: "Financial Quiz", key: "fq.admin", label: "Open admin console", description: "Open the Financial Quiz admin console." },
  { group: "fq", groupLabel: "Financial Quiz", key: "fq.accounts.manage", label: "Manage FQ accounts", description: "Create, edit, approve or disable Financial Quiz accounts." },
  { group: "fq", groupLabel: "Financial Quiz", key: "fq.organisations.manage", label: "Manage organisations", description: "Edit Financial Quiz organisations and their content." },
  { group: "fq", groupLabel: "Financial Quiz", key: "fq.invites.send", label: "Send FQ invites", description: "Invite people to Financial Quiz." },
  { group: "fq", groupLabel: "Financial Quiz", key: "fq.billing.manage", label: "Manage FQ billing", description: "Manage Financial Quiz billing and entitlements." },
  { group: "fq", groupLabel: "Financial Quiz", key: "fq.analytics.view", label: "View FQ analytics", description: "See Financial Quiz activity and analytics." },

  // Suite analytics dashboard (analytics.lifesmartfinance.com)
  { group: "analytics", groupLabel: "Analytics", key: "analytics.view", label: "View suite analytics", description: "Open the all-apps analytics dashboard: visitors, top pages, events and enquiry counts." },

  // Wrapped (shared across apps that ship a yearly story)
  { group: "wrapped", groupLabel: "Wrapped", key: "wrapped.view_all", label: "View all of LifeSmart Wrapped", description: "See the platform-wide Wrapped, not only your own." },

  // Other SSO apps — reserved for when those apps switch the enforcement flag on
  { group: "networth", groupLabel: "Net Worth Tool", key: "networth.admin", label: "Net Worth admin", description: "Open Net Worth Tool staff or admin tools." },
  { group: "networth", groupLabel: "Net Worth Tool", key: "networth.billing.manage", label: "Manage Net Worth billing", description: "Manage Net Worth Tool billing." },
  { group: "spzero", groupLabel: "SPZero", key: "spzero.admin", label: "SPZero admin", description: "Open SPZero staff or admin tools." },
  { group: "home", groupLabel: "Home", key: "home.admin", label: "Home admin", description: "Open LifeSmart Home staff or admin tools." },
];

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

export const PERMISSION_BY_KEY: Record<string, PermissionDef> = Object.fromEntries(
  PERMISSIONS.map((p) => [p.key, p]),
);

export function isPermissionKey(value: unknown): value is string {
  return typeof value === "string" && value in PERMISSION_BY_KEY;
}

export function permissionGroups(): { id: string; label: string; permissions: PermissionDef[] }[] {
  const order: string[] = [];
  const map = new Map<string, { id: string; label: string; permissions: PermissionDef[] }>();
  for (const p of PERMISSIONS) {
    if (!map.has(p.group)) {
      order.push(p.group);
      map.set(p.group, { id: p.group, label: p.groupLabel, permissions: [] });
    }
    map.get(p.group)!.permissions.push(p);
  }
  return order.map((id) => map.get(id)!);
}

/** Areas Intern (and similar limited roles) must not receive by default. */
export const SENSITIVE_PERMISSIONS = [
  "accounts.users.roles",
  "accounts.roles.manage",
  "api_keys.manage",
  "accounts.domains.manage",
  "buzzer.billing.manage",
  "buzzer.data.export",
  "buzzer.schools.link",
  "buzzer.schools.manage",
  "buzzer.accounts.roles",
  "buzzer.access.manage",
  "fq.billing.manage",
  "networth.billing.manage",
] as const;

/** Admin-only catalogue keys Leadership must not inherit by default. */
export const ADMIN_ONLY_PERMISSIONS = [
  "accounts.roles.manage",
  "accounts.onboarding.manage",
  "api_keys.manage",
] as const;

export const LEADERSHIP_PERMISSIONS: string[] = PERMISSION_KEYS.filter(
  (k) => !(ADMIN_ONLY_PERMISSIONS as readonly string[]).includes(k),
);

export const STAFF_PERMISSIONS: string[] = [
  "accounts.users.view",
  "accounts.invites.view",
  "accounts.invites.send",
  "buzzer.sessions.run",
  "buzzer.staff.view",
  "buzzer.league.view",
  "buzzer.analytics.view",
  "fq.analytics.view",
];

export const INTERN_PERMISSIONS: string[] = [
  "buzzer.sessions.run",
  "buzzer.staff.view",
  "buzzer.league.view",
];

/** Extra grants on top of Staff for Carlyn (EA to the CEO). Stored as per-person grants. */
export const CARLYN_EXTRA_GRANTS: string[] = [
  "accounts.users.manage",
  "accounts.users.staff",
  "accounts.invites.revoke",
  "accounts.audit.view",
  "accounts.email_log.view",
  "accounts.email_log.refresh",
  "wrapped.view_all",
];

export const SYSTEM_ROLES: Record<
  SystemRoleId,
  { id: SystemRoleId; name: string; description: string; permissions: string[]; implicitAll?: boolean }
> = {
  admin: {
    id: "admin",
    name: "Admin",
    description: "Full access to every permission, including ones added later. Maps to the legacy admin flag.",
    permissions: [...PERMISSION_KEYS],
    implicitAll: true,
  },
  leadership: {
    id: "leadership",
    name: "Leadership",
    description: "Operational access across apps, including billing, exports and school linking. Cannot edit the role catalogue.",
    permissions: [...LEADERSHIP_PERMISSIONS],
  },
  staff: {
    id: "staff",
    name: "Staff",
    description: "Day-to-day work: invite people, run sessions, view league and analytics. No billing, exports, school linking or staff admin.",
    permissions: [...STAFF_PERMISSIONS],
  },
  intern: {
    id: "intern",
    name: "Intern",
    description: "Limited: run sessions and view staff/league. No billing, exports, staff admin, school linking or accounts admin.",
    permissions: [...INTERN_PERMISSIONS],
  },
};

export function isSystemRoleId(id: string): id is SystemRoleId {
  return (SYSTEM_ROLE_IDS as readonly string[]).includes(id);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isProtectedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const n = normalizeEmail(email);
  return (PROTECTED_ADMIN_EMAILS as readonly string[]).includes(n);
}

export type EffectiveInput = {
  roleIds: string[];
  /** Permissions granted by each role id (Admin may omit — implicit all). */
  permissionsByRole: Record<string, string[]>;
  overrides?: PermissionOverride[];
  /** Legacy user.role === "admin". */
  legacyAdmin?: boolean;
  /** If true, deny overrides are ignored and every catalogue key is granted. */
  protectedAdmin?: boolean;
};

export function evaluateEffectivePermissions(input: EffectiveInput): string[] {
  const all = PERMISSION_KEYS;
  if (input.protectedAdmin) return [...all];

  const granted = new Set<string>();
  const isAdmin = input.legacyAdmin || input.roleIds.includes("admin");
  if (isAdmin) {
    for (const k of all) granted.add(k);
  } else {
    for (const roleId of input.roleIds) {
      const keys = roleId === "admin" ? all : (input.permissionsByRole[roleId] ?? []);
      for (const k of keys) if (isPermissionKey(k)) granted.add(k);
    }
  }

  for (const o of input.overrides ?? []) {
    if (!isPermissionKey(o.permission)) continue;
    if (o.effect === "deny") granted.delete(o.permission);
    else if (o.effect === "grant") granted.add(o.permission);
  }

  return all.filter((k) => granted.has(k));
}

export function hasKey(effective: readonly string[], key: string): boolean {
  return effective.includes(key);
}

/** True when the person may open the accounts /admin area at all. */
export function canOpenAccountsAdmin(effective: readonly string[], legacyAdmin = false): boolean {
  if (legacyAdmin || effective.includes("accounts.roles.manage")) return true;
  return effective.some((k) => k.startsWith("accounts."));
}

export function isPermissionsEnforced(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== "string") return false;
  const v = value.trim().toLowerCase();
  return v === "true" || v === "1" || v === "on" || v === "yes";
}

/**
 * Flag-gated check for downstream apps.
 * - Flag off: returns null (keep existing local logic).
 * - Flag on, and `permissions` claim present: whether the key is granted.
 * - Flag on, no claim (e.g. a teacher who only has a local app role): null,
 *   so the local role still works.
 */
export function hasPermission(
  permissions: string[] | null | undefined,
  key: string,
  enforced: boolean,
): boolean | null {
  if (!enforced) return null;
  if (!permissions) return null;
  return permissions.includes(key);
}

export function permissionsFromClaims(claims: Record<string, unknown> | null | undefined): string[] | null {
  const raw = claims?.[PERMISSIONS_CLAIM];
  if (!Array.isArray(raw)) return null;
  return raw.filter((k): k is string => typeof k === "string");
}

export const LAST_ADMIN_MESSAGE = "The last admin can't be removed.";
export const PROTECTED_ADMIN_MESSAGE = "This account must keep the Admin role.";

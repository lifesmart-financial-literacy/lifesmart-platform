/**
 * LifeSmart permission catalogue, ordered access levels, and effective-permission
 * evaluation.
 *
 * Downstream apps should leave LIFESMART_PERMISSIONS_ENFORCED off until Humza
 * approves. When the flag is off, hasPermission() returns null and the app
 * keeps its existing local roles/gates. When it is on, use the `permissions`
 * claim from the OIDC ID token or userinfo (issued under the profile or
 * permissions scope). Teachers who only have a local app role and no claim
 * keep that local role - the flag only tightens LifeSmart staff paths when
 * a permissions claim is present.
 *
 * Access levels (high → low): Owner > Admin > Leadership > Staff > Intern > Viewer.
 * Higher levels inherit everything below. Owner holds every permission, including
 * ones added later (wildcard `*`). See docs/ACCESS-LEVELS.md.
 */

export const PERMISSIONS_CLAIM = "permissions";
export const PERMISSIONS_SCOPE = "permissions";
export const ENFORCEMENT_FLAG = "LIFESMART_PERMISSIONS_ENFORCED";

/** Claim / check token meaning "every permission, including future ones". */
export const WILDCARD_PERMISSION = "*";

/**
 * Emails that always receive Owner on sign-up / sign-in and cannot be demoted
 * or disabled through the UI. Env `ALWAYS_OWNER_EMAILS` may add more (comma-separated).
 */
export const ALWAYS_OWNER_EMAILS = ["humzab1711@hotmail.com", "ali@lifesmartfinance.com"] as const;

/**
 * @deprecated Prefer ALWAYS_OWNER_EMAILS. Kept so disable/enable guards and
 * older call sites keep working without a rename churn.
 */
export const PROTECTED_ADMIN_EMAILS = ALWAYS_OWNER_EMAILS;

/** Ordered high → low. Existing role ids keep working via this list. */
export const ACCESS_LEVEL_IDS = [
  "owner",
  "admin",
  "leadership",
  "staff",
  "intern",
  "viewer",
] as const;
export type AccessLevelId = (typeof ACCESS_LEVEL_IDS)[number];

/** Alias: system roles are the access levels. */
export const SYSTEM_ROLE_IDS = ACCESS_LEVEL_IDS;
export type SystemRoleId = AccessLevelId;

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
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.view",
    label: "View users",
    description: "See the user list in the accounts admin.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.disable",
    label: "Disable or enable users",
    description:
      "Disable or re-enable a LifeSmart account (signs them out everywhere and blocks SSO).",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.staff",
    label: "Edit staff profile",
    description:
      "View and edit another staff member's global profile (name, photo, title, organisation, timezone, preferences).",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.roles",
    label: "Assign roles and overrides",
    description: "Attach roles and per-person grants or denials.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.mfa_reset",
    label: "Reset two-step sign-in",
    description:
      "Support-assisted recovery: remove someone's authenticator app and passkeys, sign them out everywhere and email them. Audited.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.invites.view",
    label: "View invites",
    description: "See pending and accepted invites.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.invites.send",
    label: "Send invites",
    description: "Invite someone and resend a link.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.invites.revoke",
    label: "Revoke invites",
    description: "Invalidate a pending invite.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.domains.manage",
    label: "Manage allowed domains",
    description: "Add or remove email domains that may sign up without an invite.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.audit.view",
    label: "View audit log",
    description: "Read the accounts audit log.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.audit.export",
    label: "Export audit log",
    description: "Download a CSV of the filtered audit log and change log retention.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.email_log.view",
    label: "View email log",
    description: "Read outbound accounts emails and their delivery status.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.email_log.refresh",
    label: "Refresh email status",
    description: "Pull the latest delivery status from Resend.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.email_log.export",
    label: "Export email log",
    description: "Download a CSV of the filtered email log.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.roles.manage",
    label: "Manage roles",
    description: "Create, rename, edit and delete custom roles and their permission checklists.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.onboarding.manage",
    label: "Manage onboarding",
    description: "Turn staff onboarding features on or off and edit welcome resource links.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.orgs.view",
    label: "View organisations",
    description: "See schools, businesses and other organisations in the accounts admin.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.orgs.manage",
    label: "Manage organisations",
    description: "Create organisations, edit their profile, and suspend or reactivate them.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.orgs.members",
    label: "Manage organisation members",
    description: "Invite people into an organisation and change or remove their organisation role.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.orgs.entitlements",
    label: "Manage organisation tools",
    description: "Turn tools on or off for an organisation, including seats and dates.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.orgs.support",
    label: "Open an organisation support session",
    description: "View an organisation's tools as a LifeSmart employee without becoming a member.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.view_as",
    label: "View as someone",
    description: "See the portal as another person sees it, read only and time limited. Audited.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.users.export",
    label: "Export people",
    description: "Download the people list as a file.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.support.manage",
    label: "Answer support requests",
    description: "Read and answer the questions people send from the help page.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.platform.manage",
    label: "Manage platform settings",
    description: "Feature flags, notices, maintenance mode and email wording.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "accounts.clients.manage",
    label: "Manage connected apps",
    description: "Register apps that sign people in with LifeSmart, and rotate their secrets.",
  },
  {
    group: "accounts",
    groupLabel: "Accounts",
    key: "api_keys.manage",
    label: "Manage API keys",
    description: "View, create, rotate and revoke Analytics API keys for every LifeSmart app.",
  },

  // Buzzer (LifeSmart.live) - mirrors teacher vs staff vs admin gates in the Buzzer app
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.sessions.run",
    label: "Run sessions",
    description: "Host or run a live classroom session.",
  },
  {
    group: "cafe",
    groupLabel: "Keep the Cafe Open",
    key: "cafe.sessions.host",
    label: "Host a cafe session",
    description:
      "Open a Keep the Cafe Open room for a Lady Fatemah Trust capacity-building session.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.staff.view",
    label: "View staff area",
    description: "Open the Buzzer staff dashboard (read-only).",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.staff.manage",
    label: "Manage staff area",
    description: "Make changes in the Buzzer staff dashboard (ops, release notes, team names).",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.access.manage",
    label: "Manage school access list",
    description: "Allow, pause or block teacher domains and access requests.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.schools.link",
    label: "Link schools",
    description: "Link teachers and staff-run classes to schools.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.schools.manage",
    label: "Manage schools",
    description: "Edit or merge school profiles.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.league.view",
    label: "View league",
    description: "See league standings and observations.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.league.manage",
    label: "Manage league",
    description: "Adjust league settings or entries.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.billing.manage",
    label: "Manage billing",
    description: "Open Buzzer billing and subscription tools.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.data.export",
    label: "Export data",
    description: "Export Buzzer data.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.analytics.view",
    label: "View analytics",
    description: "See staff analytics and usage.",
  },
  {
    group: "buzzer",
    groupLabel: "Buzzer",
    key: "buzzer.accounts.roles",
    label: "Manage Buzzer account roles",
    description: "Change a Buzzer user's teacher/staff/admin role (staff admin).",
  },

  // Financial Quiz
  {
    group: "fq",
    groupLabel: "Financial Quiz",
    key: "fq.admin",
    label: "Open admin console",
    description: "Open the Financial Quiz admin console.",
  },
  {
    group: "fq",
    groupLabel: "Financial Quiz",
    key: "fq.accounts.manage",
    label: "Manage FQ accounts",
    description: "Create, edit, approve or disable Financial Quiz accounts.",
  },
  {
    group: "fq",
    groupLabel: "Financial Quiz",
    key: "fq.organisations.manage",
    label: "Manage organisations",
    description: "Edit Financial Quiz organisations and their content.",
  },
  {
    group: "fq",
    groupLabel: "Financial Quiz",
    key: "fq.invites.send",
    label: "Send FQ invites",
    description: "Invite people to Financial Quiz.",
  },
  {
    group: "fq",
    groupLabel: "Financial Quiz",
    key: "fq.billing.manage",
    label: "Manage FQ billing",
    description: "Manage Financial Quiz billing and entitlements.",
  },
  {
    group: "fq",
    groupLabel: "Financial Quiz",
    key: "fq.analytics.view",
    label: "View FQ analytics",
    description: "See Financial Quiz activity and analytics.",
  },

  // Suite analytics dashboard (analytics.lifesmartfinance.com)
  {
    group: "analytics",
    groupLabel: "Analytics",
    key: "analytics.view",
    label: "View suite analytics",
    description:
      "Open the all-apps analytics dashboard: visitors, top pages, events and enquiry counts.",
  },

  // Wrapped (shared across apps that ship a yearly story)
  {
    group: "wrapped",
    groupLabel: "Wrapped",
    key: "wrapped.view_all",
    label: "View all of LifeSmart Wrapped",
    description: "See the platform-wide Wrapped, not only your own.",
  },

  // Other SSO apps - reserved for when those apps switch the enforcement flag on
  {
    group: "networth",
    groupLabel: "Net Worth Tool",
    key: "networth.admin",
    label: "Net Worth admin",
    description: "Open Net Worth Tool staff or admin tools.",
  },
  {
    group: "networth",
    groupLabel: "Net Worth Tool",
    key: "networth.billing.manage",
    label: "Manage Net Worth billing",
    description: "Manage Net Worth Tool billing.",
  },
  {
    group: "spzero",
    groupLabel: "SPZero",
    key: "spzero.admin",
    label: "SPZero admin",
    description: "Open SPZero staff or admin tools.",
  },
  {
    group: "home",
    groupLabel: "Home",
    key: "home.admin",
    label: "Home admin",
    description: "Open LifeSmart Home staff or admin tools.",
  },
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
  "accounts.users.mfa_reset",
  "accounts.roles.manage",
  "api_keys.manage",
  "accounts.domains.manage",
  "accounts.users.view_as",
  "accounts.users.export",
  "accounts.platform.manage",
  "accounts.clients.manage",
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
  "accounts.audit.export",
  "accounts.email_log.export",
  "api_keys.manage",
  "accounts.orgs.manage",
  "accounts.orgs.members",
  "accounts.orgs.entitlements",
  "accounts.orgs.support",
  "accounts.users.view_as",
  "accounts.users.export",
  "accounts.platform.manage",
  "accounts.clients.manage",
] as const;

/** Own (non-inherited) grants per level. Higher levels also inherit everything below. */
export const VIEWER_OWN_PERMISSIONS: string[] = ["analytics.view"];

export const INTERN_OWN_PERMISSIONS: string[] = [
  "buzzer.sessions.run",
  "cafe.sessions.host",
  "buzzer.staff.view",
  "buzzer.league.view",
];

export const STAFF_OWN_PERMISSIONS: string[] = [
  "accounts.users.view",
  "accounts.invites.view",
  "accounts.invites.send",
  "buzzer.analytics.view",
  "fq.analytics.view",
];

/** Leadership adds ops/billing/exports on top of Staff (and below). */
export const LEADERSHIP_OWN_PERMISSIONS: string[] = PERMISSION_KEYS.filter(
  (k) =>
    !(ADMIN_ONLY_PERMISSIONS as readonly string[]).includes(k) &&
    !VIEWER_OWN_PERMISSIONS.includes(k) &&
    !INTERN_OWN_PERMISSIONS.includes(k) &&
    !STAFF_OWN_PERMISSIONS.includes(k),
);

function uniqueKeys(keys: string[]): string[] {
  const out: string[] = [];
  for (const k of keys) if (isPermissionKey(k) && !out.includes(k)) out.push(k);
  return PERMISSION_KEYS.filter((k) => out.includes(k));
}

function inherit(...bundles: string[][]): string[] {
  return uniqueKeys(bundles.flat());
}

export const VIEWER_PERMISSIONS: string[] = inherit(VIEWER_OWN_PERMISSIONS);
export const INTERN_PERMISSIONS: string[] = inherit(INTERN_OWN_PERMISSIONS, VIEWER_PERMISSIONS);
export const STAFF_PERMISSIONS: string[] = inherit(STAFF_OWN_PERMISSIONS, INTERN_PERMISSIONS);
export const LEADERSHIP_PERMISSIONS: string[] = inherit(
  LEADERSHIP_OWN_PERMISSIONS,
  STAFF_PERMISSIONS,
);
/** Admin = every current catalogue key (synced on Worker start). Not a future wildcard. */
export const ADMIN_PERMISSIONS: string[] = [...PERMISSION_KEYS];

export type AccessLevelDef = {
  id: AccessLevelId;
  name: string;
  description: string;
  /** Rank: higher number = more powerful. Owner = 100. */
  rank: number;
  permissions: string[];
  /** Owner only: holds every permission including ones added later. */
  implicitAll?: boolean;
  /** Shown under the Access level dropdown. */
  summary: string;
};

export const ACCESS_LEVELS: Record<AccessLevelId, AccessLevelDef> = {
  owner: {
    id: "owner",
    name: "Owner",
    description: "Super-admin. Every permission, including ones added later. Can grant Owner.",
    rank: 100,
    permissions: [...PERMISSION_KEYS],
    implicitAll: true,
    summary: "Full control of accounts, keys, every app admin surface, and future permissions.",
  },
  admin: {
    id: "admin",
    name: "Admin",
    description:
      "Full access to every current permission. Maps to the legacy admin flag. Cannot grant Owner.",
    rank: 80,
    permissions: [...ADMIN_PERMISSIONS],
    summary:
      "All current catalogue permissions (roles, API keys, disable users, billing, analytics).",
  },
  leadership: {
    id: "leadership",
    name: "Leadership",
    description:
      "Operational access across apps, including billing, exports and school linking. Cannot edit the role catalogue or API keys.",
    rank: 60,
    permissions: [...LEADERSHIP_PERMISSIONS],
    summary:
      "Ops across apps (billing, exports, disable users, analytics). No role catalogue or API keys.",
  },
  staff: {
    id: "staff",
    name: "Staff",
    description:
      "Day-to-day work: invite people, run sessions, view league and app analytics. No billing, exports, school linking or staff admin.",
    rank: 40,
    permissions: [...STAFF_PERMISSIONS],
    summary:
      "Invite people, run sessions, view league and app analytics. Default for @lifesmartfinance.com.",
  },
  intern: {
    id: "intern",
    name: "Intern",
    description:
      "Limited: run sessions and view staff/league plus suite analytics. No accounts admin.",
    rank: 20,
    permissions: [...INTERN_PERMISSIONS],
    summary: "Run sessions, view staff/league and suite analytics. No accounts admin.",
  },
  viewer: {
    id: "viewer",
    name: "Viewer",
    description: "Read-only suite analytics. No accounts or app admin tools.",
    rank: 10,
    permissions: [...VIEWER_PERMISSIONS],
    summary: "Open the suite analytics dashboard only.",
  },
};

/** Back-compat shape used by ensureSystemRoles and the roles API. */
export const SYSTEM_ROLES: Record<
  SystemRoleId,
  {
    id: SystemRoleId;
    name: string;
    description: string;
    permissions: string[];
    implicitAll?: boolean;
  }
> = Object.fromEntries(
  ACCESS_LEVEL_IDS.map((id) => {
    const level = ACCESS_LEVELS[id];
    return [
      id,
      {
        id: level.id,
        name: level.name,
        description: level.description,
        permissions: [...level.permissions],
        ...(level.implicitAll ? { implicitAll: true } : {}),
      },
    ];
  }),
) as Record<
  SystemRoleId,
  {
    id: SystemRoleId;
    name: string;
    description: string;
    permissions: string[];
    implicitAll?: boolean;
  }
>;

/** Extra grants on top of Staff for Carlyn (EA to the CEO). Stored as per-person grants. */
export const CARLYN_EXTRA_GRANTS: string[] = [
  "accounts.users.disable",
  "accounts.users.staff",
  "accounts.invites.revoke",
  "accounts.audit.view",
  "accounts.audit.export",
  "accounts.email_log.view",
  "accounts.email_log.refresh",
  "accounts.email_log.export",
  "wrapped.view_all",
];

/** New @lifesmartfinance.com sign-ups get this level when they have no invite roles. */
export const DOMAIN_DEFAULT_ACCESS_LEVEL: AccessLevelId = "staff";
export const DOMAIN_DEFAULT_EMAIL_DOMAIN = "lifesmartfinance.com";

export function isAccessLevelId(id: string): id is AccessLevelId {
  return (ACCESS_LEVEL_IDS as readonly string[]).includes(id);
}

export function isSystemRoleId(id: string): id is SystemRoleId {
  return isAccessLevelId(id);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function parseEmailList(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[,;\s]+/)
    .map((e) => normalizeEmail(e))
    .filter((e) => e.includes("@"));
}

/** Built-in always-owners plus any extras from ALWAYS_OWNER_EMAILS. */
export function alwaysOwnerEmails(envValue?: string | null): string[] {
  return [...new Set([...(ALWAYS_OWNER_EMAILS as readonly string[]), ...parseEmailList(envValue)])];
}

export function isAlwaysOwnerEmail(
  email: string | null | undefined,
  envValue?: string | null,
): boolean {
  if (!email) return false;
  return alwaysOwnerEmails(envValue).includes(normalizeEmail(email));
}

/** Alias for disable/enable PR and older call sites. */
export function isProtectedAdminEmail(
  email: string | null | undefined,
  envValue?: string | null,
): boolean {
  return isAlwaysOwnerEmail(email, envValue);
}

export function accessLevelRank(id: string | null | undefined): number {
  if (!id || !isAccessLevelId(id)) return -1;
  return ACCESS_LEVELS[id].rank;
}

/** Highest access level among role ids (custom roles ignored). */
export function primaryAccessLevel(roleIds: readonly string[]): AccessLevelId | null {
  let best: AccessLevelId | null = null;
  let bestRank = -1;
  for (const id of roleIds) {
    if (!isAccessLevelId(id)) continue;
    const rank = ACCESS_LEVELS[id].rank;
    if (rank > bestRank) {
      best = id;
      bestRank = rank;
    }
  }
  return best;
}

/**
 * Actor may assign `targetLevel` when their own level is strictly above it,
 * except Owner who may assign Owner. Admins cannot grant Owner.
 */
export function canAssignAccessLevel(
  actorLevel: AccessLevelId | null,
  targetLevel: AccessLevelId,
): boolean {
  if (!actorLevel) return false;
  if (targetLevel === "owner") return actorLevel === "owner";
  return ACCESS_LEVELS[actorLevel].rank > ACCESS_LEVELS[targetLevel].rank;
}

/** Resolve domain-default level from env (falls back to Staff / lifesmartfinance.com). */
export function domainDefaultAccessLevel(envLevel?: string | null): AccessLevelId {
  const raw = (envLevel ?? "").trim().toLowerCase();
  return isAccessLevelId(raw) ? raw : DOMAIN_DEFAULT_ACCESS_LEVEL;
}

export function matchesDomainDefault(
  email: string | null | undefined,
  envDomain?: string | null,
): boolean {
  if (!email) return false;
  const domain = normalizeEmail(envDomain || DOMAIN_DEFAULT_EMAIL_DOMAIN).replace(/^@/, "");
  const e = normalizeEmail(email);
  return e.endsWith(`@${domain}`);
}

export type EffectiveInput = {
  roleIds: string[];
  /** Permissions granted by each role id (Owner/Admin may omit - implicit all current). */
  /** Permissions granted by each role id (Admin may omit - implicit all). */
  permissionsByRole: Record<string, string[]>;
  overrides?: PermissionOverride[];
  /** Legacy user.role === "admin". Treated as Admin level. */
  legacyAdmin?: boolean;
  /**
   * Always-owner email (or equivalent). Deny overrides are ignored and every
   * catalogue key is granted. Prefer this name; `protectedAdmin` is an alias.
   */
  alwaysOwner?: boolean;
  /** @deprecated Alias of alwaysOwner for disable/enable compatibility. */
  protectedAdmin?: boolean;
};

export function holdsAllPermissions(input: EffectiveInput): boolean {
  return Boolean(input.alwaysOwner || input.protectedAdmin || input.roleIds.includes("owner"));
}

export function evaluateEffectivePermissions(input: EffectiveInput): string[] {
  const all = PERMISSION_KEYS;
  if (holdsAllPermissions(input)) return [...all];

  const granted = new Set<string>();
  const isAdmin = input.legacyAdmin || input.roleIds.includes("admin");
  if (isAdmin) {
    for (const k of all) granted.add(k);
  } else {
    for (const roleId of input.roleIds) {
      if (roleId === "owner" || roleId === "admin") {
        for (const k of all) granted.add(k);
        continue;
      }
      const keys = input.permissionsByRole[roleId] ?? [];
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

/**
 * Permissions array for OIDC claims / session. Owners get `*` plus every current
 * key so consumers that only check concrete keys keep working, and ones that
 * understand the wildcard cover future catalogue entries.
 */
export function permissionsClaim(
  effective: readonly string[],
  opts?: { owner?: boolean },
): string[] {
  if (opts?.owner || effective.includes(WILDCARD_PERMISSION)) {
    return [WILDCARD_PERMISSION, ...PERMISSION_KEYS];
  }
  // Owner role yields the full catalogue from evaluateEffectivePermissions.
  if (
    effective.length === PERMISSION_KEYS.length &&
    PERMISSION_KEYS.every((k) => effective.includes(k))
  ) {
    // Ambiguous Admin vs Owner - callers should pass owner:true for Owner.
    return [...effective];
  }
  return [...effective];
}

export function hasKey(effective: readonly string[], key: string): boolean {
  if (effective.includes(WILDCARD_PERMISSION)) return true;
  return effective.includes(key);
}

/** True when the person may open the accounts /admin area at all. */
export function canOpenAccountsAdmin(effective: readonly string[], legacyAdmin = false): boolean {
  if (legacyAdmin || hasKey(effective, "accounts.roles.manage")) return true;
  return effective.some((k) => k !== WILDCARD_PERMISSION && k.startsWith("accounts."));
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
 * - Flag on, and `permissions` claim present: whether the key is granted
 *   (including via wildcard `*`).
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
  return hasKey(permissions, key);
}

export function permissionsFromClaims(
  claims: Record<string, unknown> | null | undefined,
): string[] | null {
  const raw = claims?.[PERMISSIONS_CLAIM];
  if (!Array.isArray(raw)) return null;
  return raw.filter((k): k is string => typeof k === "string");
}

/**
 * Tools an organisation can be granted. These keys are not part of PERMISSIONS,
 * so Owner and Admin `*` do not become "every school". A tenant key is only
 * meaningful together with an org_id.
 */
export const TENANT_TOOL_IDS = ["live", "financial-quiz", "networth", "home", "cafe"] as const;
export type TenantToolId = (typeof TENANT_TOOL_IDS)[number];

export type TenantToolDef = {
  id: TenantToolId;
  name: string;
  /** Id in the accounts app directory (DIRECTORY_APPS). */
  directoryAppId: string;
  /** Keys for an organisation member while this tool is entitled. */
  member: string[];
  /** Keys for an organisation admin or owner while this tool is entitled. */
  admin: string[];
};

export const TENANT_TOOLS: readonly TenantToolDef[] = [
  {
    id: "live",
    name: "LifeSmart.live",
    directoryAppId: "buzzer",
    member: ["live.sessions.host"],
    admin: ["live.sessions.host", "live.teachers.manage", "live.results.view"],
  },
  {
    id: "financial-quiz",
    name: "Financial Quiz",
    directoryAppId: "financial-quiz",
    member: ["financial-quiz.content.use"],
    admin: [
      "financial-quiz.content.use",
      "financial-quiz.people.manage",
      "financial-quiz.content.manage",
    ],
  },
  {
    id: "networth",
    name: "Net Worth Tool",
    directoryAppId: "networth",
    member: ["networth.workshop.use"],
    admin: ["networth.workshop.use", "networth.cohort.manage"],
  },
  {
    id: "home",
    name: "LifeSmart Home",
    directoryAppId: "home",
    member: ["home.launcher.open"],
    admin: ["home.launcher.open"],
  },
  {
    id: "cafe",
    name: "Keep the Cafe Open",
    directoryAppId: "cafe",
    member: ["cafe.room.host"],
    admin: ["cafe.room.host", "cafe.results.view"],
  },
] as const;

/** People management inside one organisation. Not a staff permission. */
export const ORG_DIRECTORY_PERMISSIONS = [
  "org.members.invite",
  "org.members.remove",
  "org.members.roles",
] as const;

export const TENANT_PERMISSION_KEYS: string[] = [
  ...new Set(TENANT_TOOLS.flatMap((t) => [...t.member, ...t.admin])),
  ...ORG_DIRECTORY_PERMISSIONS,
];

export type OrgMemberRole = "owner" | "admin" | "member";
export type EntitlementStatus = "active" | "trial" | "paused";

export type TenantEntitlement = {
  toolId: string;
  status: EntitlementStatus | string;
  startsAt?: Date | string | null;
  endsAt?: Date | string | null;
};

export function isTenantToolId(value: string): value is TenantToolId {
  return (TENANT_TOOL_IDS as readonly string[]).includes(value);
}

export function isTenantPermissionKey(value: string): boolean {
  return TENANT_PERMISSION_KEYS.includes(value);
}

export function tenantTool(id: string): TenantToolDef | null {
  return TENANT_TOOLS.find((t) => t.id === id) ?? null;
}

/** True when the entitlement should grant access at `now`. */
export function isEntitlementActive(entitlement: TenantEntitlement, now = new Date()): boolean {
  if (entitlement.status !== "active" && entitlement.status !== "trial") return false;
  const start = entitlement.startsAt ? new Date(entitlement.startsAt) : null;
  const end = entitlement.endsAt ? new Date(entitlement.endsAt) : null;
  if (start && !Number.isNaN(start.getTime()) && start.getTime() > now.getTime()) return false;
  if (end && !Number.isNaN(end.getTime()) && end.getTime() <= now.getTime()) return false;
  return true;
}

/**
 * Tenant permissions for one organisation membership.
 * A suspended organisation, a missing role, or a tool that is paused or out of
 * date yields no keys. Staff catalogue keys are never returned.
 */
export function evaluateTenantAccess(input: {
  orgStatus: "active" | "suspended" | string;
  orgRole: OrgMemberRole | null;
  entitlements: readonly TenantEntitlement[];
  now?: Date;
}): { entitlements: string[]; permissions: string[] } {
  if (input.orgStatus !== "active" || !input.orgRole) return { entitlements: [], permissions: [] };
  const now = input.now ?? new Date();
  const toolIds: string[] = [];
  const keys = new Set<string>();
  for (const entitlement of input.entitlements) {
    if (!isTenantToolId(entitlement.toolId) || !isEntitlementActive(entitlement, now)) continue;
    const tool = tenantTool(entitlement.toolId);
    if (!tool) continue;
    toolIds.push(tool.id);
    const bundle = input.orgRole === "member" ? tool.member : tool.admin;
    for (const key of bundle) keys.add(key);
  }
  if (input.orgRole === "owner" || input.orgRole === "admin") {
    for (const key of ORG_DIRECTORY_PERMISSIONS) keys.add(key);
  }
  return {
    entitlements: toolIds,
    permissions: TENANT_PERMISSION_KEYS.filter((key) => keys.has(key)),
  };
}

export const LAST_ADMIN_MESSAGE = "The last admin can't be removed.";
export const LAST_OWNER_MESSAGE = "The last owner can't be removed.";
export const PROTECTED_ADMIN_MESSAGE = "This account must keep the Owner role.";
export const ALWAYS_OWNER_MESSAGE = PROTECTED_ADMIN_MESSAGE;
export const OWNER_ONLY_ASSIGN_MESSAGE = "Only an owner can grant or revoke Owner.";

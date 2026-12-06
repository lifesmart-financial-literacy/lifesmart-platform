import { describe, expect, it } from "vitest";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_IDS,
  ADMIN_ONLY_PERMISSIONS,
  ALWAYS_OWNER_EMAILS,
  CARLYN_EXTRA_GRANTS,
  INTERN_PERMISSIONS,
  LEADERSHIP_PERMISSIONS,
  PERMISSION_KEYS,
  SENSITIVE_PERMISSIONS,
  STAFF_PERMISSIONS,
  SYSTEM_ROLES,
  VIEWER_PERMISSIONS,
  WILDCARD_PERMISSION,
  alwaysOwnerEmails,
  canAssignAccessLevel,
  canOpenAccountsAdmin,
  evaluateEffectivePermissions,
  hasKey,
  hasPermission,
  holdsAllPermissions,
  isAccessLevelId,
  isAlwaysOwnerEmail,
  evaluateTenantAccess,
  isPermissionKey,
  isProtectedAdminEmail,
  isTenantPermissionKey,
  isSystemRoleId,
  matchesDomainDefault,
  permissionsClaim,
  permissionsFromClaims,
  primaryAccessLevel,
} from "./index";

describe("catalogue and access levels", () => {
  it("has unique keys and ordered levels Owner → Viewer", () => {
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
    expect(ACCESS_LEVEL_IDS).toEqual(["owner", "admin", "leadership", "staff", "intern", "viewer"]);
    expect(isSystemRoleId("admin")).toBe(true);
    expect(isAccessLevelId("owner")).toBe(true);
    expect(isSystemRoleId("custom")).toBe(false);
    expect(SYSTEM_ROLES.owner.implicitAll).toBe(true);
    expect(SYSTEM_ROLES.admin.implicitAll).toBeUndefined();
    expect(SYSTEM_ROLES.admin.permissions).toEqual(PERMISSION_KEYS);
    expect(SYSTEM_ROLES.owner.permissions).toEqual(PERMISSION_KEYS);
  });

  it("inherits: higher levels include everything below", () => {
    for (const key of VIEWER_PERMISSIONS) {
      expect(INTERN_PERMISSIONS).toContain(key);
      expect(STAFF_PERMISSIONS).toContain(key);
      expect(LEADERSHIP_PERMISSIONS).toContain(key);
      expect(ACCESS_LEVELS.admin.permissions).toContain(key);
    }
    for (const key of INTERN_PERMISSIONS) expect(STAFF_PERMISSIONS).toContain(key);
    for (const key of STAFF_PERMISSIONS) expect(LEADERSHIP_PERMISSIONS).toContain(key);
    expect(VIEWER_PERMISSIONS).toContain("analytics.view");
    expect(LEADERSHIP_PERMISSIONS).toContain("analytics.view");
    expect(LEADERSHIP_PERMISSIONS).toContain("accounts.users.disable");
    expect(LEADERSHIP_PERMISSIONS).not.toContain("accounts.roles.manage");
    expect(LEADERSHIP_PERMISSIONS).not.toContain("api_keys.manage");
    expect(LEADERSHIP_PERMISSIONS).toContain("accounts.orgs.view");
    expect(LEADERSHIP_PERMISSIONS).not.toContain("accounts.orgs.manage");
    expect(STAFF_PERMISSIONS).not.toContain("accounts.orgs.view");
    expect(PERMISSION_KEYS).not.toContain("live.sessions.host");
    expect(isPermissionKey("live.sessions.host")).toBe(false);
    expect(isTenantPermissionKey("live.sessions.host")).toBe(true);
    expect(PERMISSION_KEYS).toContain("cafe.sessions.host");
    expect(INTERN_PERMISSIONS).toContain("cafe.sessions.host");
    expect(STAFF_PERMISSIONS).toContain("cafe.sessions.host");
    expect(isPermissionKey("cafe.room.host")).toBe(false);
    expect(isTenantPermissionKey("cafe.room.host")).toBe(true);
    expect(isTenantPermissionKey("cafe.results.view")).toBe(true);
  });

  it("keeps Intern and Staff off billing, exports, school linking and staff admin", () => {
    for (const key of SENSITIVE_PERMISSIONS) {
      expect(STAFF_PERMISSIONS).not.toContain(key);
      expect(INTERN_PERMISSIONS).not.toContain(key);
      expect(VIEWER_PERMISSIONS).not.toContain(key);
    }
    for (const key of ADMIN_ONLY_PERMISSIONS) {
      expect(LEADERSHIP_PERMISSIONS).not.toContain(key);
    }
    expect(LEADERSHIP_PERMISSIONS).toContain("buzzer.billing.manage");
    expect(PERMISSION_KEYS).toContain("api_keys.manage");
    expect(PERMISSION_KEYS).toContain("accounts.users.disable");
  });
});

describe("evaluateEffectivePermissions", () => {
  it("treats Owner, always-owner, Admin and the legacy admin flag as everything", () => {
    expect(evaluateEffectivePermissions({ roleIds: ["owner"], permissionsByRole: {} })).toEqual(
      PERMISSION_KEYS,
    );
    expect(
      evaluateEffectivePermissions({
        roleIds: [],
        permissionsByRole: {},
        alwaysOwner: true,
      }),
    ).toEqual(PERMISSION_KEYS);
    expect(evaluateEffectivePermissions({ roleIds: ["admin"], permissionsByRole: {} })).toEqual(
      PERMISSION_KEYS,
    );
    expect(
      evaluateEffectivePermissions({
        roleIds: [],
        permissionsByRole: {},
        legacyAdmin: true,
      }),
    ).toEqual(PERMISSION_KEYS);
    expect(holdsAllPermissions({ roleIds: ["owner"], permissionsByRole: {} })).toBe(true);
    expect(holdsAllPermissions({ roleIds: ["admin"], permissionsByRole: {} })).toBe(false);
  });

  it("unions roles and lets deny win over grant, including over Admin", () => {
    const keys = evaluateEffectivePermissions({
      roleIds: ["staff", "intern"],
      permissionsByRole: {
        staff: STAFF_PERMISSIONS,
        intern: INTERN_PERMISSIONS,
      },
      overrides: [
        { permission: "wrapped.view_all", effect: "grant", reason: "EA" },
        { permission: "buzzer.league.view", effect: "deny", reason: "not yet" },
      ],
    });
    expect(keys).toContain("wrapped.view_all");
    expect(keys).toContain("accounts.invites.send");
    expect(keys).toContain("analytics.view");
    expect(keys).not.toContain("buzzer.league.view");
    expect(keys).not.toContain("buzzer.billing.manage");
  });

  it("ignores overrides that would lock an always-owner out", () => {
    const keys = evaluateEffectivePermissions({
      roleIds: [],
      permissionsByRole: {},
      overrides: [{ permission: "accounts.roles.manage", effect: "deny", reason: "x" }],
      protectedAdmin: true,
    });
    expect(keys).toEqual(PERMISSION_KEYS);
  });

  it("ignores unknown permission keys", () => {
    expect(isPermissionKey("not.a.key")).toBe(false);
    const keys = evaluateEffectivePermissions({
      roleIds: ["staff"],
      permissionsByRole: { staff: ["accounts.users.view", "not.a.key"] },
      overrides: [{ permission: "also.fake", effect: "grant", reason: null }],
    });
    expect(keys).toEqual(["accounts.users.view"]);
  });
});

describe("wildcard claims and hasPermission", () => {
  it("puts * plus every catalogue key on an owner claim", () => {
    const claim = permissionsClaim(PERMISSION_KEYS, { owner: true });
    expect(claim[0]).toBe(WILDCARD_PERMISSION);
    expect(claim).toEqual(expect.arrayContaining(PERMISSION_KEYS));
    expect(hasKey(claim, "analytics.view")).toBe(true);
    expect(hasKey(claim, "api_keys.manage")).toBe(true);
    expect(hasKey(claim, "brand.new.permission")).toBe(true);
  });

  it("treats wildcard as every permission when enforcement is on", () => {
    expect(hasPermission([WILDCARD_PERMISSION], "analytics.view", true)).toBe(true);
    expect(hasPermission([WILDCARD_PERMISSION], "api_keys.manage", true)).toBe(true);
    expect(hasPermission(["fq.admin"], "fq.admin", false)).toBeNull();
    expect(hasPermission(null, "fq.admin", true)).toBeNull();
    expect(hasPermission(["fq.admin"], "fq.admin", true)).toBe(true);
    expect(hasPermission(["fq.admin"], "fq.billing.manage", true)).toBe(false);
    expect(permissionsFromClaims({ permissions: ["*", "fq.admin"] })).toEqual(["*", "fq.admin"]);
  });
});

describe("always-owner and assignment guards", () => {
  it("treats Humza and Ali as always-owners and merges env extras", () => {
    expect(ALWAYS_OWNER_EMAILS).toEqual(
      expect.arrayContaining(["humzab1711@hotmail.com", "ali@lifesmartfinance.com"]),
    );
    expect(isAlwaysOwnerEmail("HumzaB1711@hotmail.com")).toBe(true);
    expect(isAlwaysOwnerEmail("ali@lifesmartfinance.com")).toBe(true);
    expect(isProtectedAdminEmail("ali@lifesmartfinance.com")).toBe(true);
    expect(isAlwaysOwnerEmail("other@lifesmartfinance.com")).toBe(false);
    expect(alwaysOwnerEmails(" extra@lifesmartfinance.com ")).toEqual(
      expect.arrayContaining([
        "humzab1711@hotmail.com",
        "ali@lifesmartfinance.com",
        "extra@lifesmartfinance.com",
      ]),
    );
  });

  it("only lets Owner assign Owner; others assign strictly below themselves", () => {
    expect(canAssignAccessLevel("owner", "owner")).toBe(true);
    expect(canAssignAccessLevel("owner", "admin")).toBe(true);
    expect(canAssignAccessLevel("admin", "owner")).toBe(false);
    expect(canAssignAccessLevel("admin", "admin")).toBe(false);
    expect(canAssignAccessLevel("admin", "leadership")).toBe(true);
    expect(canAssignAccessLevel("staff", "intern")).toBe(true);
    expect(canAssignAccessLevel("staff", "staff")).toBe(false);
    expect(canAssignAccessLevel(null, "viewer")).toBe(false);
    expect(primaryAccessLevel(["staff", "leadership", "custom"])).toBe("leadership");
    expect(primaryAccessLevel(["viewer", "owner"])).toBe("owner");
  });

  it("matches the lifesmartfinance.com domain default", () => {
    expect(matchesDomainDefault("new@lifesmartfinance.com")).toBe(true);
    expect(matchesDomainDefault("new@school.org")).toBe(false);
  });

  it("lets people with any accounts permission open /admin", () => {
    expect(canOpenAccountsAdmin(["accounts.audit.view"])).toBe(true);
    expect(canOpenAccountsAdmin([WILDCARD_PERMISSION])).toBe(true);
    expect(canOpenAccountsAdmin(["buzzer.sessions.run"])).toBe(false);
    expect(canOpenAccountsAdmin([], true)).toBe(true);
  });

  it("lists Carlyn extras on top of Staff without giving her billing or role admin", () => {
    const keys = evaluateEffectivePermissions({
      roleIds: ["staff"],
      permissionsByRole: { staff: STAFF_PERMISSIONS },
      overrides: CARLYN_EXTRA_GRANTS.map((permission) => ({
        permission,
        effect: "grant" as const,
        reason: "EA to the CEO",
      })),
    });
    expect(keys).toContain("accounts.invites.send");
    expect(keys).toContain("accounts.audit.view");
    expect(keys).toContain("accounts.users.disable");
    expect(keys).toContain("wrapped.view_all");
    expect(keys).toContain("analytics.view");
    expect(keys).not.toContain("buzzer.billing.manage");
    expect(keys).not.toContain("accounts.roles.manage");
    expect(keys).not.toContain("buzzer.schools.link");
  });
  it("gives suite analytics.view to Viewer and every level that inherits it", () => {
    expect(isPermissionKey("analytics.view")).toBe(true);
    expect(SYSTEM_ROLES.viewer.permissions).toContain("analytics.view");
    expect(SYSTEM_ROLES.intern.permissions).toContain("analytics.view");
    expect(SYSTEM_ROLES.staff.permissions).toContain("analytics.view");
    expect(SYSTEM_ROLES.leadership.permissions).toContain("analytics.view");
    expect(SYSTEM_ROLES.admin.permissions).toContain("analytics.view");
    const staff = evaluateEffectivePermissions({
      roleIds: ["staff"],
      permissionsByRole: { staff: STAFF_PERMISSIONS },
    });
    expect(staff).toContain("analytics.view");
  });

  it("keeps onboarding.manage Admin-only (not Leadership)", () => {
    expect(SYSTEM_ROLES.admin.permissions).toContain("accounts.onboarding.manage");
    expect(SYSTEM_ROLES.leadership.permissions).not.toContain("accounts.onboarding.manage");
    expect(SYSTEM_ROLES.staff.permissions).not.toContain("accounts.onboarding.manage");
  });
});

describe("tenant tool access", () => {
  const live = { toolId: "live", status: "active" as const };

  it("gives a member only the member keys for an entitled tool", () => {
    const access = evaluateTenantAccess({
      orgStatus: "active",
      orgRole: "member",
      entitlements: [live],
    });
    expect(access.entitlements).toEqual(["live"]);
    expect(access.permissions).toEqual(["live.sessions.host"]);
  });

  it("gives an admin the admin keys plus organisation member management", () => {
    const access = evaluateTenantAccess({
      orgStatus: "active",
      orgRole: "admin",
      entitlements: [live],
    });
    expect(access.permissions).toEqual(
      expect.arrayContaining([
        "live.sessions.host",
        "live.teachers.manage",
        "live.results.view",
        "org.members.invite",
        "org.members.remove",
        "org.members.roles",
      ]),
    );
    expect(access.permissions).not.toContain("accounts.orgs.manage");
    expect(access.permissions).not.toContain("buzzer.schools.manage");
  });

  it("still lets an owner manage people when no tool is entitled", () => {
    const access = evaluateTenantAccess({
      orgStatus: "active",
      orgRole: "owner",
      entitlements: [],
    });
    expect(access.entitlements).toEqual([]);
    expect(access.permissions).toEqual([
      "org.members.invite",
      "org.members.remove",
      "org.members.roles",
    ]);
  });

  it("drops keys when the tool is paused, out of date, or the organisation is suspended", () => {
    expect(
      evaluateTenantAccess({
        orgStatus: "active",
        orgRole: "member",
        entitlements: [{ toolId: "live", status: "paused" }],
      }).permissions,
    ).toEqual([]);
    expect(
      evaluateTenantAccess({
        orgStatus: "active",
        orgRole: "member",
        entitlements: [{ toolId: "live", status: "active", endsAt: "2020-01-01T00:00:00.000Z" }],
        now: new Date("2026-01-01T00:00:00.000Z"),
      }).permissions,
    ).toEqual([]);
    expect(
      evaluateTenantAccess({
        orgStatus: "suspended",
        orgRole: "admin",
        entitlements: [live],
      }),
    ).toEqual({ entitlements: [], permissions: [] });
  });
});

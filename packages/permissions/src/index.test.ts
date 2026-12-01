import { describe, expect, it } from "vitest";
import {
  CARLYN_EXTRA_GRANTS,
  INTERN_PERMISSIONS,
  LEADERSHIP_PERMISSIONS,
  PERMISSION_KEYS,
  SENSITIVE_PERMISSIONS,
  STAFF_PERMISSIONS,
  SYSTEM_ROLES,
  canOpenAccountsAdmin,
  evaluateEffectivePermissions,
  hasPermission,
  isPermissionKey,
  isProtectedAdminEmail,
  isSystemRoleId,
  permissionsFromClaims,
} from "./index";

describe("catalogue", () => {
  it("has unique keys and stable system role ids", () => {
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
    expect(isSystemRoleId("admin")).toBe(true);
    expect(isSystemRoleId("custom")).toBe(false);
    expect(SYSTEM_ROLES.admin.implicitAll).toBe(true);
    expect(SYSTEM_ROLES.admin.permissions).toEqual(PERMISSION_KEYS);
  });

  it("keeps Intern and Staff off billing, exports, school linking and staff admin", () => {
    for (const key of SENSITIVE_PERMISSIONS) {
      expect(STAFF_PERMISSIONS).not.toContain(key);
      expect(INTERN_PERMISSIONS).not.toContain(key);
    }
    expect(LEADERSHIP_PERMISSIONS).not.toContain("accounts.roles.manage");
    expect(LEADERSHIP_PERMISSIONS).not.toContain("api_keys.manage");
    expect(LEADERSHIP_PERMISSIONS).toContain("buzzer.billing.manage");
    expect(LEADERSHIP_PERMISSIONS).toContain("buzzer.schools.link");
    expect(LEADERSHIP_PERMISSIONS).toContain("buzzer.data.export");
    expect(PERMISSION_KEYS).toContain("api_keys.manage");
  });
});

describe("evaluateEffectivePermissions", () => {
  it("treats the Admin role and the legacy admin flag as everything", () => {
    const viaRole = evaluateEffectivePermissions({ roleIds: ["admin"], permissionsByRole: {} });
    const viaLegacy = evaluateEffectivePermissions({
      roleIds: [],
      permissionsByRole: {},
      legacyAdmin: true,
    });
    expect(viaRole).toEqual(PERMISSION_KEYS);
    expect(viaLegacy).toEqual(PERMISSION_KEYS);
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
    expect(keys).not.toContain("buzzer.league.view");
    expect(keys).not.toContain("buzzer.billing.manage");
  });

  it("ignores overrides that would lock a protected admin out", () => {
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

describe("helpers", () => {
  it("recognises Humza as a protected admin", () => {
    expect(isProtectedAdminEmail("HumzaB1711@hotmail.com")).toBe(true);
    expect(isProtectedAdminEmail("ali@lifesmartfinance.com")).toBe(false);
  });

  it("lets people with any accounts permission open /admin", () => {
    expect(canOpenAccountsAdmin(["accounts.audit.view"])).toBe(true);
    expect(canOpenAccountsAdmin(["buzzer.sessions.run"])).toBe(false);
    expect(canOpenAccountsAdmin([], true)).toBe(true);
  });

  it("leaves downstream apps alone when the flag is off or the claim is missing", () => {
    expect(hasPermission(["fq.admin"], "fq.admin", false)).toBeNull();
    expect(hasPermission(null, "fq.admin", true)).toBeNull();
    expect(hasPermission(["fq.admin"], "fq.admin", true)).toBe(true);
    expect(hasPermission(["fq.admin"], "fq.billing.manage", true)).toBe(false);
    expect(permissionsFromClaims({ permissions: ["fq.admin"] })).toEqual(["fq.admin"]);
    expect(permissionsFromClaims({ email: "a@b.c" })).toBeNull();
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
    expect(keys).toContain("wrapped.view_all");
    expect(keys).not.toContain("buzzer.billing.manage");
    expect(keys).not.toContain("accounts.roles.manage");
    expect(keys).not.toContain("buzzer.schools.link");
  });
  it("gives analytics.view to Admin and Leadership but not Staff or Intern", () => {
    expect(isPermissionKey("analytics.view")).toBe(true);
    expect(SYSTEM_ROLES.admin.permissions).toContain("analytics.view");
    expect(SYSTEM_ROLES.leadership.permissions).toContain("analytics.view");
    expect(SYSTEM_ROLES.staff.permissions).not.toContain("analytics.view");
    expect(SYSTEM_ROLES.intern.permissions).not.toContain("analytics.view");
    const staff = evaluateEffectivePermissions({
      roleIds: ["staff"],
      permissionsByRole: { staff: STAFF_PERMISSIONS },
    });
    expect(staff).not.toContain("analytics.view");
  });

  it("keeps onboarding.manage Admin-only (not Leadership)", () => {
    expect(SYSTEM_ROLES.admin.permissions).toContain("accounts.onboarding.manage");
    expect(SYSTEM_ROLES.leadership.permissions).not.toContain("accounts.onboarding.manage");
    expect(SYSTEM_ROLES.staff.permissions).not.toContain("accounts.onboarding.manage");
  });
});

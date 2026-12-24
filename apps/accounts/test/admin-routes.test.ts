import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ADMIN_SHELL_JS, ADMIN_USERS_JS } from "../src/admin-client";
import { HASH_REDIRECTS } from "../src/admin-pages";
import { page } from "../src/old-pages";

describe("admin console routes (ENG-33)", () => {
  it("renders a dedicated users page and person page with stable URLs", () => {
    const users = page("admin", {
      redirect: "/",
      google: false,
      adminSection: "users",
      adminTitle: "Users",
    });
    expect(users).toContain('href="/admin/users"');
    expect(users).toContain("/assets/admin-users.js");
    expect(users).not.toContain("/assets/admin-roles.js");
    expect(users).not.toContain('id="role-cards"');
    expect(users).toContain('data-admin-section="users"');

    const person = page("admin", {
      redirect: "/",
      google: false,
      adminSection: "user",
      adminTitle: "Person",
      adminEntityId: "user_1",
    });
    expect(person).toContain('data-entity-id="user_1"');
    expect(person).toContain("/assets/admin-user.js");
    expect(person).toContain('id="user-detail"');
  });

  it("groups nav by People, Access, Organisations and System", () => {
    const html = page("admin", { redirect: "/", google: false, adminSection: "home" });
    expect(html).toContain("People");
    expect(html).toContain("Access");
    expect(html).toContain("Organisations");
    expect(html).toContain("System");
    expect(html).toContain('href="/admin/audit"');
    expect(html).toContain('href="/admin/keys"');
    expect(html).toContain("Pending invites to chase");
    expect(html).toContain("Users without roles");
  });

  it("keeps legacy hash redirects in the shell script", () => {
    expect(HASH_REDIRECTS.users).toBe("/admin/users");
    expect(HASH_REDIRECTS.overrides).toBe("/admin/users");
    expect(ADMIN_SHELL_JS).toContain('users: "/admin/users"');
    expect(ADMIN_SHELL_JS).toContain("location.replace");
  });

  it("keeps data-can on admin nav links", () => {
    const html = page("admin", { redirect: "/", google: false, adminSection: "home" });
    expect(html).toContain('data-can="usersView"');
    expect(html).toContain('data-can="rolesManage"');
    expect(html).toContain('data-can="apiKeysManage"');
  });

  it("keeps /admin/users JS under 25 KB gzip", () => {
    const gzip = gzipSync(Buffer.from(ADMIN_USERS_JS)).length;
    expect(gzip).toBeLessThan(25 * 1024);
  });
});

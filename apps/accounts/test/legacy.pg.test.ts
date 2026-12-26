import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { usePgApp } from "./pg";

const t = usePgApp();
const roleOf = async (id: string) =>
  (await t.sql.query(`SELECT role FROM "user" WHERE id = $1`, [id]))[0]!.role;

describe("the old admin column", () => {
  it("opens nothing by itself", async () => {
    const ada = await t.person("ada@lifesmart.example");
    await t.sql.query(`UPDATE "user" SET role = 'admin' WHERE id = $1`, [ada.id]);
    expect((await ada.get("/api/admin/users")).status).toBe(403);
    expect((await t.access().effectivePermissions(ada.id)).permissions).not.toContain(
      "accounts.roles.manage",
    );
    expect(await t.access().countAdmins()).toBe(0);
  });

  it("follows the access level, for Better Auth", async () => {
    const ada = await t.person("ada@lifesmart.example", { roles: ["admin"] });
    expect(await roleOf(ada.id)).toBe("admin");
    await t.access().setUserRoleIds(ada.id, ["staff"]);
    expect(await roleOf(ada.id)).toBe("user");
  });

  it("becomes the Admin level for staff who only had the column", async () => {
    const only = await t.person("only@lifesmart.example");
    const owner = await t.person("owner@lifesmart.example", { roles: ["owner"] });
    const outside = await t.person("outside@oakfield.example");
    await t.sql.query(`UPDATE "user" SET role = 'admin' WHERE id = ANY($1::text[])`, [
      [only.id, outside.id],
    ]);
    await t.sql.query(`UPDATE "user" SET principal = 'external' WHERE id = $1`, [outside.id]);
    const file = new URL("../migrations/0030_admin_flag.sql", import.meta.url);
    // Twice, because a release that failed half way is run again.
    for (let n = 0; n < 2; n += 1) {
      for (const statement of readFileSync(file, "utf8").split(/;\r?\n/)) {
        if (statement.trim()) await t.sql.query(statement);
      }
    }
    expect(await t.access().getUserRoleIds(only.id)).toContain("admin");
    expect(await t.access().getUserRoleIds(owner.id)).toEqual(["owner"]);
    expect(await t.access().getUserRoleIds(outside.id)).not.toContain("admin");
    expect(await roleOf(outside.id)).toBe("user");
    expect((await only.get("/api/admin/users")).status).toBe(200);
  });
});

describe("somebody whose level is not Admin", () => {
  it("can turn an account off, and on again", async () => {
    const lead = await t.person("lead@lifesmart.example", { roles: ["leadership"] });
    const sam = await t.person("sam@lifesmart.example");
    const banned = async () =>
      (await t.sql.query(`SELECT banned FROM "user" WHERE id = $1`, [sam.id]))[0]!.banned;
    const change = (disabled: boolean) =>
      lead.post(`/api/admin/users/${sam.id}/${disabled ? "disable" : "enable"}`, {
        reason: "Left the company",
      });
    expect((await change(true)).status).toBe(200);
    expect(await banned()).toBe(true);
    expect((await change(false)).status).toBe(200);
    expect(await banned()).toBe(false);
  });
});

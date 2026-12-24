import { describe, expect, it } from "vitest";
import {
  ALWAYS_OWNER_EMAILS,
  PERMISSION_KEYS,
  WILDCARD_PERMISSION,
  STAFF_PERMISSIONS,
} from "../../../packages/permissions/src/index";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ SIGNUP_MODE: "open", RESEND_API_KEY: "re_test" });

type Users = { id: string; email: string; role?: string }[];

async function ownerSession() {
  const made = makeApp();
  const email = ALWAYS_OWNER_EMAILS[0];
  const res = await made.app.request(
    "/api/auth/sign-up/email",
    json({ email, password: "correct horse battery", name: "Humza" }),
    open,
  );
  expect(res.status).toBe(200);
  const user = (made.db.user as Users).find((u) => u.email === email)!;
  user.role = "admin";
  await made.access.applyAccessDefaults(user.id, email);
  // Keep userMeta email for always-owner checks in the memory store.
  made.access.userMeta.set(user.id, { email });
  await made.access.setUserRoleIds(user.id, ["admin"]);
  const signIn = await made.app.request(
    "/api/auth/sign-in/email",
    json({ email, password: "correct horse battery" }),
    invite,
  );
  return { ...made, owner: cookieFrom(signIn), email };
}

describe("access levels", () => {
  it("seeds Owner and Viewer and returns levels on /api/admin/me", async () => {
    const { app, owner } = await ownerSession();
    const roles = (await (
      await app.request("/api/admin/roles", { headers: { cookie: owner } }, invite)
    ).json()) as { roles: { id: string }[] };
    expect(roles.roles.map((r) => r.id).sort()).toEqual([
      "admin",
      "intern",
      "leadership",
      "owner",
      "staff",
      "viewer",
    ]);

    const me = (await (
      await app.request("/api/admin/me", { headers: { cookie: owner } }, invite)
    ).json()) as {
      owner: boolean;
      alwaysOwner: boolean;
      accessLevel: string;
      permissionsClaim: string[];
      accessLevels: { id: string; assignable: boolean }[];
      can: { apiKeysManage: boolean; usersDisable: boolean };
    };
    expect(me.owner).toBe(true);
    expect(me.alwaysOwner).toBe(true);
    expect(me.accessLevel).toBe("owner");
    expect(me.permissionsClaim[0]).toBe(WILDCARD_PERMISSION);
    expect(me.permissionsClaim).toEqual(expect.arrayContaining(PERMISSION_KEYS));
    expect(me.can.apiKeysManage).toBe(true);
    expect(me.can.usersDisable).toBe(true);
    expect(me.accessLevels.find((l) => l.id === "owner")?.assignable).toBe(true);
    expect(me.accessLevels.find((l) => l.id === "admin")?.assignable).toBe(true);
  });

  it("lets an owner set access levels and blocks demoting always-owners", async () => {
    const { app, owner, db, access, email } = await ownerSession();
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "lead@example.com", password: "correct horse battery", name: "Lead" }),
      open,
    );
    const lead = (db.user as Users).find((u) => u.email === "lead@example.com")!;
    const set = await app.request(
      `/api/admin/users/${lead.id}/roles`,
      json({ accessLevel: "leadership" }, ACCOUNTS, owner),
      invite,
    );
    expect(set.status).toBe(200);
    const body = (await set.json()) as { accessLevel: string; permissions: string[] };
    expect(body.accessLevel).toBe("leadership");
    expect(body.permissions).toContain("analytics.view");
    expect(body.permissions).toContain("accounts.users.disable");
    expect(body.permissions).not.toContain("api_keys.manage");

    const ownerUser = (db.user as Users).find((u) => u.email === email)!;
    const demote = await app.request(
      `/api/admin/users/${ownerUser.id}/roles`,
      json({ accessLevel: "staff" }, ACCOUNTS, owner),
      invite,
    );
    expect(demote.status).toBe(400);
    expect(((await demote.json()) as { error: string }).error).toBe("PROTECTED");
    expect(await access.countOwners()).toBeGreaterThanOrEqual(1);
  });

  it("blocks admins from granting Owner and applies always-owner on Ali", async () => {
    const { app, owner, db, access } = await ownerSession();
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "ops@example.com", password: "correct horse battery", name: "Ops" }),
      open,
    );
    const ops = (db.user as Users).find((u) => u.email === "ops@example.com")!;
    expect(
      (
        await app.request(
          `/api/admin/users/${ops.id}/roles`,
          json({ accessLevel: "admin" }, ACCOUNTS, owner),
          invite,
        )
      ).status,
    ).toBe(200);

    const opsSignIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "ops@example.com", password: "correct horse battery" }),
      invite,
    );
    const opsCookie = cookieFrom(opsSignIn);

    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "newbie@example.com", password: "correct horse battery", name: "N" }),
      open,
    );
    const newbie = (db.user as Users).find((u) => u.email === "newbie@example.com")!;
    const grantOwner = await app.request(
      `/api/admin/users/${newbie.id}/roles`,
      json({ accessLevel: "owner" }, ACCOUNTS, opsCookie),
      invite,
    );
    expect(grantOwner.status).toBe(400);
    expect(((await grantOwner.json()) as { error: string }).error).toBe("PROTECTED");

    const ali = ALWAYS_OWNER_EMAILS[1];
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: ali, password: "correct horse battery", name: "Ali" }),
      open,
    );
    const aliUser = (db.user as Users).find((u) => u.email === ali)!;
    access.userMeta.set(aliUser.id, { email: ali });
    await access.applyAccessDefaults(aliUser.id, ali);
    const eff = await access.effectivePermissions(aliUser.id, { email: ali });
    expect(eff.alwaysOwner).toBe(true);
    expect(eff.owner).toBe(true);
    expect(eff.accessLevel).toBe("owner");
    expect(eff.permissionsClaim[0]).toBe(WILDCARD_PERMISSION);
    expect(eff.permissions).toEqual(PERMISSION_KEYS);
  });

  it("gives @lifesmartfinance.com sign-ups Staff by default", async () => {
    const { app, owner, db, access } = await ownerSession();
    await app.request(
      "/api/auth/sign-up/email",
      json({
        email: "newhire@lifesmartfinance.com",
        password: "correct horse battery",
        name: "New",
      }),
      open,
    );
    const user = (db.user as Users).find((u) => u.email === "newhire@lifesmartfinance.com")!;
    access.userMeta.set(user.id, { email: user.email });
    await access.applyAccessDefaults(user.id, user.email);
    const eff = await access.effectivePermissions(user.id, { email: user.email });
    expect(eff.accessLevel).toBe("staff");
    expect(eff.permissions).toEqual(expect.arrayContaining(STAFF_PERMISSIONS));
    expect(eff.permissions).toContain("analytics.view");
    expect(eff.permissions).not.toContain("api_keys.manage");

    const list = await app.request("/api/admin/users", { headers: { cookie: owner } }, invite);
    expect(list.status).toBe(200);
  });

  it("refuses disabling an always-owner email", async () => {
    const { app, owner, db, access } = await ownerSession();
    const ali = ALWAYS_OWNER_EMAILS[1];
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: ali, password: "correct horse battery", name: "Ali" }),
      open,
    );
    const aliUser = (db.user as Users).find((u) => u.email === ali)!;
    access.userMeta.set(aliUser.id, { email: ali });
    await access.setUserRoleIds(aliUser.id, ["admin"]);
    await access.applyAccessDefaults(aliUser.id, ali);
    const res = await app.request(
      `/api/admin/users/${aliUser.id}/disable`,
      json({ reason: "test" }, ACCOUNTS, owner),
      invite,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("PROTECTED");
  });
});

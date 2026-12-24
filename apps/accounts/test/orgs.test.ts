import { describe, expect, it } from "vitest";
import { ALWAYS_OWNER_EMAILS, STAFF_PERMISSIONS } from "../../../packages/permissions/src/index";
import { hashInviteToken, INVITE_HEADER, memoryAccessStore } from "../src/access";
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
  const user = (made.db.user as Users).find((row) => row.email === email)!;
  user.role = "admin";
  await made.access.applyAccessDefaults(user.id, email);
  made.access.userMeta.set(user.id, { email, legacyAdmin: true });
  const signIn = await made.app.request(
    "/api/auth/sign-in/email",
    json({ email, password: "correct horse battery" }),
    invite,
  );
  return { ...made, owner: cookieFrom(signIn), ownerId: user.id };
}

const future = () => new Date(Date.now() + 60_000);

describe("organisation access", () => {
  it("gives an external member only the live keys for their role", async () => {
    const access = memoryAccessStore();
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [{ toolId: "live", status: "active", seats: null }],
    });
    await access.orgs.setPrincipal("teacher", "external");
    await access.orgs.addMember(org.id, "teacher", "member", null);
    await access.orgs.setActive("teacher", org.id, null);
    const effective = await access.effectivePermissions("teacher");
    expect(effective.principal).toBe("external");
    expect(effective.accessLevel).toBeNull();
    expect(effective.entitlements).toEqual(["live"]);
    expect(effective.permissions).toEqual(["live.sessions.host"]);
    expect(effective.permissionsClaim).not.toContain("*");
    expect(effective.org).toMatchObject({ id: org.id, role: "member", support: false });
  });

  it("clears those keys when the tool is paused, expired, the org is suspended, or the member is removed", async () => {
    const access = memoryAccessStore();
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [{ toolId: "live", status: "active", seats: null }],
    });
    await access.orgs.setPrincipal("teacher", "external");
    await access.orgs.addMember(org.id, "teacher", "member", null);

    await access.orgs.upsertEntitlement(org.id, { toolId: "live", status: "paused", seats: null });
    expect((await access.effectivePermissions("teacher")).permissions).toEqual([]);

    await access.orgs.upsertEntitlement(org.id, {
      toolId: "live",
      status: "active",
      seats: null,
      endsAt: new Date(Date.now() - 60_000),
    });
    expect((await access.effectivePermissions("teacher")).permissions).toEqual([]);

    await access.orgs.upsertEntitlement(org.id, { toolId: "live", status: "active", seats: null });
    expect((await access.effectivePermissions("teacher")).permissions).toEqual([
      "live.sessions.host",
    ]);
    await access.orgs.setStatus(org.id, "suspended");
    expect((await access.effectivePermissions("teacher")).permissions).toEqual([]);

    await access.orgs.setStatus(org.id, "active");
    await access.orgs.removeMember(org.id, "teacher");
    expect((await access.effectivePermissions("teacher")).permissions).toEqual([]);
    expect((await access.effectivePermissions("teacher")).org).toBeNull();
  });

  it("blocks another invite once the seat cap is full", async () => {
    const access = memoryAccessStore();
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [{ toolId: "live", status: "active", seats: 1 }],
    });
    await access.createInvite({
      email: "one@north.school",
      name: null,
      invitedBy: null,
      tokenHash: await hashInviteToken("one"),
      expiresAt: future(),
      organisationId: org.id,
      orgRole: "member",
      principal: "external",
    });
    await expect(
      access.createInvite({
        email: "two@north.school",
        name: null,
        invitedBy: null,
        tokenHash: await hashInviteToken("two"),
        expiresAt: future(),
        organisationId: org.id,
        orgRole: "member",
        principal: "external",
      }),
    ).rejects.toMatchObject({ code: "SEAT_LIMIT" });
  });

  it("refuses a domain another organisation has proven", async () => {
    const access = memoryAccessStore();
    const north = await access.orgs.create({
      name: "North School",
      kind: "school",
      domains: ["north.school"],
    });
    await access.orgs.verifyDomain(north.id, "north.school", "staff");
    await expect(
      access.orgs.create({
        name: "South School",
        kind: "school",
        domains: ["north.school"],
      }),
    ).rejects.toMatchObject({ code: "DOMAIN_TAKEN" });
  });

  it("leaves a staff employee's permissions on the staff ladder", async () => {
    const access = memoryAccessStore();
    await access.applyAccessDefaults("staff-user", "colleague@lifesmartfinance.com");
    await access.setUserRoleIds("staff-user", ["staff"]);
    const effective = await access.effectivePermissions("staff-user", {
      email: "colleague@lifesmartfinance.com",
      legacyAdmin: false,
    });
    expect(effective.principal).toBe("employee");
    expect(effective.permissions).toEqual(STAFF_PERMISSIONS);
    expect(effective.permissions).not.toContain("live.sessions.host");
    expect(effective.permissions).not.toContain("accounts.orgs.view");
    expect(effective.permissions).not.toContain("accounts.orgs.manage");
    expect(effective.org).toBeNull();
  });

  it("keeps a support session off the member list and off the staff permission array", async () => {
    const access = memoryAccessStore();
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [{ toolId: "live", status: "active", seats: null }],
    });
    await access.applyAccessDefaults("helper", "helper@lifesmartfinance.com");
    await access.setUserRoleIds("helper", ["staff"]);
    await access.orgs.openSupport({
      organisationId: org.id,
      userId: "helper",
      reason: "A teacher is locked out",
      sessionId: null,
    });
    const effective = await access.effectivePermissions("helper", {
      email: "helper@lifesmartfinance.com",
      legacyAdmin: false,
    });
    expect(effective.permissions).toEqual(STAFF_PERMISSIONS);
    expect(effective.permissions).not.toContain("live.sessions.host");
    expect(effective.org).toMatchObject({ support: true, id: org.id });
    expect(effective.entitlements).toEqual(["live"]);
    expect(
      (await access.orgs.listMembers(org.id)).some((member) => member.userId === "helper"),
    ).toBe(false);
  });

  it("does not turn an employee into a school member when they are invited", async () => {
    const access = memoryAccessStore();
    await access.applyAccessDefaults("owner", "ali@lifesmartfinance.com");
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [{ toolId: "live", status: "active", seats: 5 }],
    });
    await access.createInvite({
      email: "ali@lifesmartfinance.com",
      name: null,
      invitedBy: null,
      tokenHash: await hashInviteToken("staff-invite"),
      expiresAt: future(),
      organisationId: org.id,
      orgRole: "admin",
      principal: "external",
    });
    await access.acceptInvites("ali@lifesmartfinance.com", "owner");
    expect(await access.orgs.getPrincipal("owner")).toBe("employee");
    expect(await access.orgs.listMembers(org.id)).toEqual([]);
  });
});

describe("organisation admin", () => {
  it("renders the organisations section for an owner", async () => {
    const { app, owner } = await ownerSession();
    const list = await app.request("/admin/orgs", { headers: { cookie: owner } }, invite);
    expect(list.status).toBe(200);
    const listHtml = await list.text();
    expect(listHtml).toContain('href="/admin/orgs"');
    expect(listHtml).toContain("Organisations");
    const create = await app.request("/admin/orgs/new", { headers: { cookie: owner } }, invite);
    expect(create.status).toBe(200);
    const html = await create.text();
    expect(html).toContain('data-action="/api/admin/orgs"');
    expect(html).toContain("LifeSmart.live");
    expect(html).toContain("Who can join");
    const domains = await app.request("/admin/domains", { headers: { cookie: owner } }, invite);
    expect(domains.status).toBe(200);
    expect(await domains.text()).toContain("Allowed domains");
  });
});

describe("organisation sign-up", () => {
  it("accepts an external invite into a membership and sets principal", async () => {
    const { app, db, access } = makeApp();
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      entitlements: [{ toolId: "live", status: "active", seats: 10 }],
    });
    const token = "north-invite-token";
    await access.createInvite({
      email: "teacher@north.school",
      name: "Ms Teacher",
      invitedBy: null,
      tokenHash: await hashInviteToken(token),
      expiresAt: future(),
      organisationId: org.id,
      orgRole: "member",
      principal: "external",
    });
    const created = await app.request(
      "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          [INVITE_HEADER]: token,
        },
        body: JSON.stringify({
          email: "teacher@north.school",
          password: "correct horse battery",
          name: "Ms Teacher",
        }),
      },
      invite,
    );
    expect(created.status).toBe(200);
    const user = (db.user as Users).find((row) => row.email === "teacher@north.school")!;
    expect(await access.orgs.getPrincipal(user.id)).toBe("external");
    expect(await access.getUserRoleIds(user.id)).toEqual([]);
    expect(await access.orgs.listMembers(org.id)).toEqual([
      expect.objectContaining({ userId: user.id, role: "member" }),
    ]);
    const cookie = cookieFrom(created);
    const session = await app.request("/api/session", { headers: { cookie } }, invite);
    expect(await session.json()).toMatchObject({
      principal: "external",
      org_id: org.id,
      org_role: "member",
      entitlements: ["live"],
      access_level: null,
      permissions: ["live.sessions.host"],
    });
  });

  it("creates an external member from a domain sign-up policy and not an employee", async () => {
    const { app, db, access } = makeApp();
    const org = await access.orgs.create({
      name: "North School",
      kind: "school",
      signupPolicy: "domain",
      domains: ["north.school"],
      entitlements: [{ toolId: "financial-quiz", status: "trial", seats: null }],
    });
    await access.orgs.verifyDomain(org.id, "north.school", "staff");
    const created = await app.request(
      "/api/auth/sign-up/email",
      json({
        email: "new@north.school",
        password: "correct horse battery",
        name: "New Teacher",
      }),
      invite,
    );
    expect(created.status).toBe(200);
    const user = (db.user as Users).find((row) => row.email === "new@north.school")!;
    expect(await access.orgs.getPrincipal(user.id)).toBe("external");
    expect(await access.getUserRoleIds(user.id)).toEqual([]);
    // Typing the address proves nothing. They join once they confirm it.
    expect(await access.orgs.listMembers(org.id)).toEqual([]);
    await access.provisionDomainOrganisation(user.id, user.email, true);
    expect(await access.orgs.listMembers(org.id)).toEqual([
      expect.objectContaining({ userId: user.id, role: "member" }),
    ]);
    const lifesmart = await access.orgs.get("org_lifesmart");
    expect(lifesmart?.members.find((member) => member.userId === user.id)).toBeUndefined();
    const onboard = await app.request(
      "/api/me/onboarding",
      { headers: { cookie: cookieFrom(created) } },
      invite,
    );
    const apps = ((await onboard.json()) as { apps: { id: string }[] }).apps.map((app) => app.id);
    expect(apps).toEqual(["home", "financial-quiz"]);
  });

  it("refuses a staff access level on an external account", async () => {
    const { app, owner, db, access } = await ownerSession();
    const org = await app.request(
      "/api/admin/orgs",
      json(
        {
          name: "North School",
          kind: "school",
          signupPolicy: "domain",
          domains: ["north.school"],
        },
        ACCOUNTS,
        owner,
      ),
      invite,
    );
    expect(org.status).toBe(201);
    const { organisation } = (await org.json()) as { organisation: { id: string } };
    await access.orgs.verifyDomain(organisation.id, "north.school", "staff");
    const created = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "pupil-teacher@north.school", password: "correct horse battery", name: "Pat" }),
      invite,
    );
    expect(created.status).toBe(200);
    const user = (db.user as Users).find((row) => row.email === "pupil-teacher@north.school");
    expect(user).toBeTruthy();
    const set = await app.request(
      `/api/admin/users/${user!.id}/roles`,
      json({ accessLevel: "staff" }, ACCOUNTS, owner),
      invite,
    );
    expect(set.status).toBe(400);
    expect(await set.json()).toMatchObject({ error: "EXTERNAL_ACCOUNT" });
    const admin = await app.request(
      `/api/admin/users/${user!.id}/roles`,
      json({ accessLevel: "admin" }, ACCOUNTS, owner),
      invite,
    );
    expect(admin.status).toBe(400);
  });
});

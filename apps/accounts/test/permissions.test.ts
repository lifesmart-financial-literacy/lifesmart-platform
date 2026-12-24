import { describe, expect, it } from "vitest";
import {
  INTERN_PERMISSIONS,
  PERMISSION_KEYS,
  STAFF_PERMISSIONS,
} from "../../../packages/permissions/src/index";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ SIGNUP_MODE: "open", RESEND_API_KEY: "re_test" });

function mailbox() {
  const sent: { to: string[]; subject: string; text: string }[] = [];
  let n = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "re_perm_" + String(++n) }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const lastLink = () => /https?:\/\/\S+/.exec(sent[sent.length - 1]?.text ?? "")?.[0] ?? "";
  return { sent, fetchImpl, lastLink };
}

type Users = { id: string; email: string; role?: string }[];

async function adminSession() {
  const box = mailbox();
  const made = makeApp(box.fetchImpl);
  const email = "humzab1711@hotmail.com";
  const res = await made.app.request(
    "/api/auth/sign-up/email",
    json({ email, password: "correct horse battery", name: "Humza" }),
    open,
  );
  expect(res.status).toBe(200);
  for (const u of made.db.user as Users) if (u.email === email) u.role = "admin";
  const user = (made.db.user as Users).find((u) => u.email === email)!;
  made.access.userMeta.set(user.id, { email });
  await made.access.setUserRoleIds(user.id, ["admin"]);
  await made.access.applyAccessDefaults(user.id, email);
  const signIn = await made.app.request(
    "/api/auth/sign-in/email",
    json({ email, password: "correct horse battery" }),
    invite,
  );
  return { ...made, box, admin: cookieFrom(signIn), email };
}

describe("custom roles and overrides", () => {
  it("seeds default roles and lets an admin create and assign them", async () => {
    const { app, admin, access, email } = await adminSession();
    const roles = (await (
      await app.request("/api/admin/roles", { headers: { cookie: admin } }, invite)
    ).json()) as {
      roles: { id: string; name: string }[];
    };
    expect(roles.roles.map((r) => r.id).sort()).toEqual([
      "admin",
      "intern",
      "leadership",
      "owner",
      "staff",
      "viewer",
    ]);

    const created = await app.request(
      "/api/admin/roles",
      json(
        {
          name: "Facilitator",
          description: "Run sessions only",
          permissions: ["buzzer.sessions.run"],
        },
        ACCOUNTS,
        admin,
      ),
      invite,
    );
    expect(created.status).toBe(201);
    const role = ((await created.json()) as { role: { id: string } }).role;

    const users = (await (
      await app.request("/api/admin/users", { headers: { cookie: admin } }, invite)
    ).json()) as { users: { id: string; email: string }[] };
    const humza = users.users.find((u) => u.email === email)!;
    const assigned = await app.request(
      `/api/admin/users/${humza.id}/roles`,
      json({ roleIds: ["owner", role.id] }, ACCOUNTS, admin),
      invite,
    );
    expect(assigned.status).toBe(200);
    const body = (await assigned.json()) as { permissions: string[]; roleIds: string[] };
    expect(body.roleIds).toEqual(expect.arrayContaining(["owner", role.id]));
    expect(body.permissions).toEqual(PERMISSION_KEYS);
    expect(access.auditRows.map((a) => a.action)).toEqual(
      expect.arrayContaining(["role.created", "roles.updated"]),
    );
  });

  it("copies invite roles onto the user at accept and shows them as effective permissions", async () => {
    const { app, admin, box, access, db } = await adminSession();
    await app.request("/api/admin/roles", { headers: { cookie: admin } }, invite);
    const sent = await app.request(
      "/api/admin/invites",
      json(
        {
          email: "intern@example.com",
          name: "Intern",
          jobTitle: "Intern",
          employeeType: "intern",
          roleIds: ["intern"],
        },
        ACCOUNTS,
        admin,
      ),
      invite,
    );
    expect(sent.status).toBe(201);
    const token = new URL(box.lastLink()).searchParams.get("token")!;
    const created = await app.request(
      "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          "x-lifesmart-invite": token,
        },
        body: JSON.stringify({
          email: "intern@example.com",
          password: "correct horse battery",
          name: "Intern",
        }),
      },
      invite,
    );
    expect(created.status).toBe(200);
    const user = (db.user as Users).find((u) => u.email === "intern@example.com")!;
    const effective = await access.effectivePermissions(user.id, {
      email: user.email,
    });
    expect(effective.roleIds).toEqual(["intern"]);
    expect(effective.permissions).toEqual(INTERN_PERMISSIONS);
  });

  it("lets deny win and keeps the last (protected) admin in place", async () => {
    const { app, admin, db, access } = await adminSession();
    await app.request("/api/admin/roles", { headers: { cookie: admin } }, invite);
    const users = (await (
      await app.request("/api/admin/users", { headers: { cookie: admin } }, invite)
    ).json()) as { users: { id: string; email: string }[] };
    const humza = users.users[0]!;

    const open = makeEnv({ SIGNUP_MODE: "open" });
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "carlyn@example.com", password: "correct horse battery", name: "Carlyn" }),
      open,
    );
    const carlyn = (db.user as Users).find((u) => u.email === "carlyn@example.com")!;
    expect(
      (
        await app.request(
          `/api/admin/users/${carlyn.id}/roles`,
          json({ roleIds: ["staff"] }, ACCOUNTS, admin),
          invite,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(
          `/api/admin/users/${carlyn.id}/overrides`,
          json(
            { permission: "wrapped.view_all", effect: "grant", reason: "EA to the CEO" },
            ACCOUNTS,
            admin,
          ),
          invite,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(
          `/api/admin/users/${carlyn.id}/overrides`,
          json(
            { permission: "buzzer.league.view", effect: "deny", reason: "not yet" },
            ACCOUNTS,
            admin,
          ),
          invite,
        )
      ).status,
    ).toBe(200);
    const effective = await access.effectivePermissions(carlyn.id, { email: carlyn.email });
    expect(effective.permissions).toEqual(
      [...STAFF_PERMISSIONS.filter((k) => k !== "buzzer.league.view"), "wrapped.view_all"].sort(
        (a, b) => PERMISSION_KEYS.indexOf(a) - PERMISSION_KEYS.indexOf(b),
      ),
    );

    const drop = await app.request(
      `/api/admin/users/${humza.id}/roles`,
      json({ roleIds: ["staff"] }, ACCOUNTS, admin),
      invite,
    );
    expect(drop.status).toBe(400);
    expect(await drop.json()).toMatchObject({ message: "This account must keep the Owner role." });
  });

  it("hides accounts admin APIs from someone with only Intern permissions", async () => {
    const { app, admin, db } = await adminSession();
    const openEnv = makeEnv({ SIGNUP_MODE: "open" });
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "intern2@example.com", password: "correct horse battery", name: "I" }),
      openEnv,
    );
    const intern = (db.user as Users).find((u) => u.email === "intern2@example.com")!;
    await app.request(
      `/api/admin/users/${intern.id}/roles`,
      json({ roleIds: ["intern"] }, ACCOUNTS, admin),
      invite,
    );
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "intern2@example.com", password: "correct horse battery" }),
      invite,
    );
    const cookie = cookieFrom(signIn);
    expect((await app.request("/admin", { headers: { cookie } }, invite)).status).toBe(403);
    expect((await app.request("/api/admin/users", { headers: { cookie } }, invite)).status).toBe(
      403,
    );
  });
});

import { describe, expect, it } from "vitest";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ RESEND_API_KEY: "re_test" });

function mailbox() {
  const sent: { to: string[]; subject: string; text: string; html: string }[] = [];
  let n = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "re_" + String(++n) }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { sent, fetchImpl };
}

type UserRow = { id: string; email: string; name?: string; emailVerified?: boolean };

async function setup() {
  const box = mailbox();
  const made = makeApp(box.fetchImpl);
  const { app, db, access } = made;
  const res = await app.request(
    "/api/auth/sign-up/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery", name: "Staff" }),
    open,
  );
  expect(res.status).toBe(200);
  for (const u of db.user as UserRow[])
    if (u.email === "staff@lifesmartfinance.com") {
      (u as UserRow & { role?: string }).role = "admin";
    }
  const signIn = await app.request(
    "/api/auth/sign-in/email",
    json({ email: "staff@lifesmartfinance.com", password: "correct horse battery" }),
    invite,
  );
  return { app, db, access, admin: cookieFrom(signIn), box };
}

async function allowSchool(app: ReturnType<typeof makeApp>["app"], admin: string) {
  await app.request(
    "/api/admin/domains",
    json({ domain: "school.org.uk" }, ACCOUNTS, admin),
    invite,
  );
}

async function addPerson(
  app: ReturnType<typeof makeApp>["app"],
  _admin: string,
  email: string,
  name: string,
) {
  const res = await app.request(
    "/api/auth/sign-up/email",
    {
      method: "POST",
      headers: { "content-type": "application/json", origin: ACCOUNTS },
      body: JSON.stringify({ email, password: "correct horse battery", name }),
    },
    invite,
  );
  expect(res.status).toBe(200);
}

async function listUsers(app: ReturnType<typeof makeApp>["app"], admin: string, query = "") {
  return (await (
    await app.request("/api/admin/users" + query, { headers: { cookie: admin } }, invite)
  ).json()) as {
    total: number;
    users: {
      id: string;
      email: string;
      name: string;
      disabled: boolean;
      emailVerified: boolean;
      employeeType: string | null;
      organisation: string | null;
      roleIds: string[];
    }[];
  };
}

describe("admin users directory filters", () => {
  it("filters disabled users on the server, not just the first page", async () => {
    const { app, admin, db } = await setup();
    await allowSchool(app, admin);
    await addPerson(app, admin, "amy@school.org.uk", "Amy One");
    await addPerson(app, admin, "amy.two@school.org.uk", "Amy Two");
    const all = await listUsers(app, admin);
    const amyOne = all.users.find((u) => u.email === "amy@school.org.uk")!;
    expect(
      (
        await app.request(
          `/api/admin/users/${amyOne.id}/disable`,
          json({ reason: "Left" }, ACCOUNTS, admin),
          invite,
        )
      ).status,
    ).toBe(200);
    const firstPage = await listUsers(app, admin, "?limit=1&sort=newest");
    expect(firstPage.users).toHaveLength(1);
    expect(firstPage.users[0]!.email).not.toBe("amy@school.org.uk");
    const disabled = await listUsers(app, admin, "?status=disabled&limit=1");
    expect(disabled.total).toBeGreaterThanOrEqual(1);
    expect(disabled.users.map((u) => u.email)).toContain("amy@school.org.uk");
    expect((db.user as UserRow[]).length).toBeGreaterThan(2);
  });

  it("filters by unconfirmed email, employee type, organisation and role", async () => {
    const { app, admin, access } = await setup();
    await allowSchool(app, admin);
    await addPerson(app, admin, "intern@school.org.uk", "Intern Amy");
    const people = await listUsers(app, admin, "?q=intern");
    const intern = people.users[0]!;
    await access.setStaffProfile(intern.id, {
      jobTitle: "Intern",
      employeeType: "intern",
      organisation: "North School",
      timezone: null,
      themePreference: "system",
      notifyEmailProduct: true,
      notifyEmailSecurity: true,
    });
    await access.setUserRoleIds(intern.id, ["staff"]);
    const byType = await listUsers(app, admin, "?employeeType=intern");
    expect(byType.users.map((u) => u.email)).toEqual(["intern@school.org.uk"]);
    const byOrg = await listUsers(app, admin, "?organisation=North");
    expect(byOrg.users.map((u) => u.email)).toEqual(["intern@school.org.uk"]);
    const byRole = await listUsers(app, admin, "?role=staff");
    expect(byRole.users.map((u) => u.email)).toContain("intern@school.org.uk");
    const unconfirmed = await listUsers(app, admin, "?unconfirmed=1&q=intern");
    expect(unconfirmed.users.every((u) => !u.emailVerified)).toBe(true);
    expect(unconfirmed.users.map((u) => u.email)).toContain("intern@school.org.uk");
  });

  it("sorts by name and last-active", async () => {
    const { app, admin } = await setup();
    await allowSchool(app, admin);
    await addPerson(app, admin, "zeta@school.org.uk", "Zeta");
    await addPerson(app, admin, "alpha@school.org.uk", "Alpha");
    const byName = await listUsers(app, admin, "?sort=name&q=school.org.uk");
    const names = byName.users.map((u) => u.name);
    const sorted = [...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    expect(names).toEqual(sorted);
    const byActive = await listUsers(app, admin, "?sort=last-active");
    expect(byActive.users.length).toBeGreaterThan(0);
  });

  it("resends confirmation for an unconfirmed user", async () => {
    const { app, admin, box } = await setup();
    await allowSchool(app, admin);
    await addPerson(app, admin, "new@school.org.uk", "New Amy");
    const listed = await listUsers(app, admin, "?q=new@school");
    const id = listed.users[0]!.id;
    const before = box.sent.length;
    const res = await app.request(
      `/api/admin/users/${id}/resend-invite`,
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, via: "verification" });
    expect(box.sent.length).toBeGreaterThan(before);
  });
});

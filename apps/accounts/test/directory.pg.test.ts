import { exportPKCS8, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { runDueJobs } from "../src/jobs";
import { patchUser, readFilter } from "../src/orgs/scim";
import { ACCOUNTS } from "./helpers";
import { usePgApp } from "./pg";

/** Keeping an organisation's people in step with a list it keeps somewhere else. */
const t = usePgApp({ SIGNUP_MODE: "open" });
type Person = Awaited<ReturnType<typeof t.person>>;
type School = Awaited<ReturnType<typeof school>>;

async function person(
  email: string,
  orgId?: string,
  role: "owner" | "admin" | "member" = "member",
) {
  const p = await t.person(email);
  await t.access().orgs.setPrincipal(p.id, "external");
  await t.sql.query(`DELETE FROM organisation_member WHERE user_id = $1`, [p.id]);
  if (orgId) await t.access().orgs.addMember(orgId, p.id, role, null);
  return p;
}
async function school(seats: number | null = null) {
  const org = await t.access().orgs.create({
    name: "Oakfield Academy",
    kind: "school",
    country: "GB",
    entitlements: [{ toolId: "live", seats }],
  });
  const owner = await person("priya@oakfield.example", org.id, "owner");
  await t.sql.query(
    `INSERT INTO organisation_domain (organisation_id, domain, verified_at)
     VALUES ($1, 'oakfield.example', now())`,
    [org.id],
  );
  return { org, owner, api: (path: string) => `/api/orgs/${org.id}/${path}` };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers in many shapes, checked below
type Loose = Record<string, any>;
const body = async <T = Loose>(res: Response) => (await res.json()) as T;
async function ok<T = Loose>(res: Response) {
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return JSON.parse(text) as T;
}
const members = async (s: School) =>
  (
    await t.sql.query(
      `SELECT split_part(u.email, '@', 1) AS name, m.role FROM organisation_member m
       JOIN "user" u ON u.id = m.user_id WHERE m.organisation_id = $1 ORDER BY 1`,
      [s.org.id],
    )
  ).map((r) => `${String(r.name)} ${String(r.role)}`);
const signedIn = async (p: Person) =>
  Boolean((await body(await p.get("/api/session"))).authenticated);
const jobs = () =>
  runDueJobs(
    {
      env: t.env,
      sql: t.sql,
      access: t.access(),
      fetch: t.fetch,
      auth: t.auth(),
    } as Parameters<typeof runDueJobs>[0],
    { force: true },
  );

describe("SCIM", () => {
  async function connected(seats: number | null = null) {
    const s = await school(seats);
    const { secret } = await ok(await s.owner.post(s.api("directory"), { source: "scim" }));
    const call = (method: string, path: string, data?: unknown, token: string = secret) =>
      t.request(`/api/scim/v2${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/scim+json" },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
    const user = (name: string, more = {}) => ({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
      externalId: `x-${name}`,
      userName: `${name}@oakfield.example`,
      name: { givenName: name, familyName: "Khan" },
      emails: [{ primary: true, type: "work", value: `${name}@oakfield.example` }],
      active: true,
      ...more,
    });
    const add = async (name: string, more = {}) => {
      const res = await call("POST", "/Users", user(name, more));
      const out = await body(res);
      expect(res.status, JSON.stringify(out)).toBe(201);
      return out;
    };
    const patch = (path: string, ...Operations: unknown[]) =>
      call("PATCH", path, {
        schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
        Operations,
      });
    return { ...s, secret, call, user, add, patch };
  }

  it("needs the token, which can be replaced", async () => {
    const s = await connected();
    expect((await s.call("GET", "/Users", undefined, "wrong")).status).toBe(401);
    expect((await t.request("/api/scim/v2/Users")).status).toBe(401);
    expect((await s.call("GET", "/Users")).status).toBe(200);
    const { secret } = await ok(await s.owner.post(s.api("directory"), { source: "scim" }));
    expect((await s.call("GET", "/Users")).status).toBe(401);
    expect((await s.call("GET", "/Users", undefined, secret)).status).toBe(200);
    const page = await (await s.owner.get(`/org/${s.org.slug}/directory`)).text();
    expect(page).toContain(`${ACCOUNTS}/api/scim/v2`);
    expect(page).not.toContain(secret);
  });

  it("does what Entra does: look, create, then turn off", async () => {
    const s = await connected();
    const look = `/Users?filter=${encodeURIComponent('userName eq "amir@oakfield.example"')}`;
    expect(await body(await s.call("GET", look))).toMatchObject({ totalResults: 0, Resources: [] });
    const amir = await s.add("amir");
    expect(amir).toMatchObject({ active: true, externalId: "x-amir", displayName: "amir Khan" });
    expect(await members(s)).toEqual(["amir member", "priya owner"]);
    expect(await body(await s.call("GET", look))).toMatchObject({
      totalResults: 1,
      Resources: [{ id: amir.id }],
    });
    expect((await s.call("POST", "/Users", s.user("amir"))).status).toBe(409);

    // An account made this way is a customer's, confirmed, and has no password to guess.
    const [row] = await t.sql.query(
      `SELECT u.principal, u.email_verified,
         (SELECT count(*)::int FROM account a WHERE a.user_id = u.id) AS ways
       FROM "user" u WHERE email = 'amir@oakfield.example'`,
    );
    expect(row).toEqual({ principal: "external", email_verified: true, ways: 0 });

    const off = await s.patch(`/Users/${amir.id}`, {
      op: "Replace",
      path: "active",
      value: "False",
    });
    expect(await body(off)).toMatchObject({ active: false });
    expect(await members(s)).toEqual(["priya owner"]);
    await s.patch(`/Users/${amir.id}`, { op: "replace", value: { active: true } });
    expect(await members(s)).toEqual(["amir member", "priya owner"]);
    expect((await s.call("DELETE", `/Users/${amir.id}`)).status).toBe(204);
    expect((await s.call("GET", `/Users/${amir.id}`)).status).toBe(404);
    expect(await members(s)).toEqual(["priya owner"]);
  });

  it("signs someone out everywhere the moment they leave", async () => {
    const s = await connected();
    const grace = await person("grace@oakfield.example", s.org.id);
    const out = await s.add("grace");
    expect(await signedIn(grace)).toBe(true);
    await s.patch(`/Users/${out.id}`, { op: "replace", path: "active", value: false });
    expect(await signedIn(grace)).toBe(false);
    const page = await (await s.owner.get(`/org/${s.org.slug}/directory`)).text();
    expect(page).toContain("1 person removed");
  });

  it("refuses what could not work, and says why", async () => {
    const s = await connected(2);
    const other = await s.call(
      "POST",
      "/Users",
      s.user("x", { emails: [{ value: "x@gmail.example" }] }),
    );
    expect(other.status).toBe(400);
    expect(await body(other)).toMatchObject({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      status: "400",
      detail: "x@gmail.example has an address at a domain you have not proven.",
    });
    await s.add("amir");
    const full = await s.call("POST", "/Users", s.user("grace"));
    expect(full.status).toBe(409);
    expect((await body(full)).detail).toContain("seats");
    expect(await body(await s.call("GET", "/Users"))).toMatchObject({ totalResults: 1 });

    const staff = await t.person("staff@oakfield.example", { roles: ["owner"] });
    expect((await s.call("POST", "/Users", s.user("staff"))).status).toBe(400);
    expect(staff.id).toBeTruthy();
  });

  it("never removes an owner", async () => {
    const s = await connected();
    const priya = await s.add("priya");
    const res = await s.patch(`/Users/${priya.id}`, {
      op: "replace",
      path: "active",
      value: false,
    });
    expect(res.status).toBe(409);
    expect((await s.call("DELETE", `/Users/${priya.id}`)).status).toBe(409);
    expect(await members(s)).toEqual(["priya owner"]);
  });

  it("gives what a group means, and takes it back", async () => {
    const s = await connected();
    const [amir, grace] = [await s.add("amir"), await s.add("grace")];
    const group = await body(
      await s.call("POST", "/Groups", { displayName: "Leaders", members: [{ value: amir.id }] }),
    );
    const { id: maths } = await body<{ id: string }>(
      await s.owner.post(s.api("groups"), { name: "Maths", kind: "department" }),
    ).catch(() => ({ id: "" }));
    const [mine] = await t.sql.query(`SELECT id FROM organisation_group WHERE name = 'Maths'`);
    const groupId = String(mine?.id ?? maths);
    await ok(await s.owner.post(s.api(`directory/groups/${group.id}`), { role: "admin", groupId }));
    expect(await members(s)).toEqual(["amir admin", "grace member", "priya owner"]);
    const inMaths = async () =>
      (
        await t.sql.query(
          `SELECT u.email FROM organisation_group_member g JOIN "user" u ON u.id = g.user_id
           WHERE g.group_id = $1 ORDER BY 1`,
          [groupId],
        )
      ).map((r) => String(r.email).split("@")[0]);
    expect(await inMaths()).toEqual(["amir"]);

    // Entra adds with a list and removes with a path. Okta removes with a list.
    await s.patch(`/Groups/${group.id}`, {
      op: "Add",
      path: "members",
      value: [{ value: grace.id }],
    });
    await s.patch(`/Groups/${group.id}`, { op: "Remove", path: `members[value eq "${amir.id}"]` });
    expect(await members(s)).toEqual(["amir member", "grace admin", "priya owner"]);
    expect(await inMaths()).toEqual(["grace"]);
    const now = await body(await s.call("GET", `/Groups/${group.id}`));
    expect(now.members.map((m: { value: string }) => m.value)).toEqual([grace.id]);
    const slim = await body(await s.call("GET", `/Groups/${group.id}?excludedAttributes=members`));
    expect(slim.members).toBeUndefined();

    expect((await s.call("DELETE", `/Groups/${group.id}`)).status).toBe(204);
    expect(await members(s)).toEqual(["amir member", "grace member", "priya owner"]);
    expect(await inMaths()).toEqual([]);
  });

  it("describes itself", async () => {
    const s = await connected();
    expect(await body(await s.call("GET", "/ServiceProviderConfig"))).toMatchObject({
      patch: { supported: true },
      bulk: { supported: false },
    });
    expect((await body(await s.call("GET", "/Schemas"))).totalResults).toBe(2);
    expect((await body(await s.call("GET", "/ResourceTypes"))).totalResults).toBe(2);
    expect((await s.call("GET", "/Users?filter=userName%20co%20%22a%22")).status).toBe(400);
    const page = await body(await s.call("GET", "/Users?startIndex=1&count=0"));
    expect(page).toMatchObject({ itemsPerPage: 0 });
  });

  it("keeps organisations apart", async () => {
    const s = await connected();
    const amir = await s.add("amir");
    const other = await t.access().orgs.create({
      name: "Elm",
      kind: "school",
      country: "GB",
      entitlements: [],
    });
    const omar = await person("omar@elm.example", other.id, "owner");
    const { secret } = await ok(
      await omar.post(`/api/orgs/${other.id}/directory`, { source: "scim" }),
    );
    expect((await s.call("GET", `/Users/${amir.id}`, undefined, secret)).status).toBe(404);
    expect((await s.call("DELETE", `/Users/${amir.id}`, undefined, secret)).status).toBe(404);
    expect((await omar.post(s.api("directory"), { source: "scim" })).status).toBe(404);
  });

  it("reads the shapes providers send", () => {
    expect(
      patchUser([
        { op: "Replace", path: "active", value: "False" },
        { op: "Add", path: 'emails[type eq "work"].value', value: "a@b.example" },
        { op: "Replace", path: "name.givenName", value: "Amir" },
        { op: "Add", value: { "name.familyName": "Khan", title: "Teacher" } },
        { op: "Add", path: "phoneNumbers", value: [{ value: "1" }] },
      ]),
    ).toEqual({
      active: false,
      emails: [{ value: "a@b.example", type: "work", primary: true }],
      name: { givenName: "Amir", familyName: "Khan" },
    });
    expect(readFilter('userName eq "a\\"b"', ["username"])).toEqual({
      attribute: "username",
      value: 'a"b',
    });
  });
});

describe("lists we read", () => {
  const G = "https://admin.googleapis.com/admin/directory/v1";
  /** A small Google Workspace. Change `staff` to change who is in the group. */
  async function workspace(staff: string[]) {
    const { privateKey } = await generateKeyPair("RS256", { extractable: true });
    const state = { staff, suspended: [] as string[], status: 200, asked: [] as string[] };
    t.onFetch((url) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "g" });
      if (!url.startsWith(G)) return null;
      state.asked.push(url);
      if (state.status !== 200) return new Response("{}", { status: state.status });
      const page = new URL(url).searchParams.get("pageToken");
      if (url.includes("/users?")) {
        const all = state.staff.map((name) => ({
          id: `g-${name}`,
          primaryEmail: `${name}@oakfield.example`,
          suspended: state.suspended.includes(name),
          name: { fullName: name },
        }));
        // Two pages, so following them is tested too.
        return Response.json(
          page ? { users: all.slice(1) } : { users: all.slice(0, 1), nextPageToken: "2" },
        );
      }
      return Response.json({
        members: [
          ...state.staff.map((name) => ({ id: `g-${name}`, type: "USER" })),
          { id: "outside", type: "USER", email: "friend@gmail.example" },
          { id: "nested", type: "GROUP" },
        ],
      });
    });
    const form = {
      source: "google",
      admin: "it@oakfield.example",
      groups: "staff@oakfield.example",
      secret: JSON.stringify({
        client_email: "sync@project.example",
        private_key: await exportPKCS8(privateKey),
      }),
    };
    return { state, form };
  }
  const waiting = async () =>
    (await t.sql.query(`SELECT id, changes FROM directory_run WHERE status = 'waiting'`))[0];
  const nextDay = () =>
    t.sql.query(`UPDATE organisation_directory SET last_sync_at = now() - interval '25 hours'`);

  it("shows the changes first, and does nothing until an owner agrees", async () => {
    const s = await school();
    const { form, state } = await workspace(["amir", "grace"]);
    await ok(await s.owner.post(s.api("directory"), form));
    expect(await members(s)).toEqual(["priya owner"]);
    await nextDay();
    await jobs();
    expect(await members(s)).toEqual(["priya owner"]);

    const page = await (await s.owner.get(`/org/${s.org.slug}/directory`)).text();
    expect(page).toContain("Look before it happens");
    expect(page).toContain("amir@oakfield.example");
    expect(page).not.toContain("PRIVATE KEY");
    const run = await waiting();
    await ok(await s.owner.post(s.api(`directory/runs/${String(run!.id)}`), { yes: true }));
    expect(await members(s)).toEqual(["amir member", "grace member", "priya owner"]);
    // The same answer cannot be given twice.
    const again = await s.owner.post(s.api(`directory/runs/${String(run!.id)}`), { yes: true });
    expect(again.status).toBe(409);

    // From then on it looks after itself.
    state.staff = ["amir", "tom"];
    await nextDay();
    await jobs();
    expect(await members(s)).toEqual(["amir member", "priya owner", "tom member"]);
    state.suspended = ["tom"];
    await nextDay();
    await jobs();
    expect(await members(s)).toEqual(["amir member", "priya owner"]);
    // Not read again until tomorrow.
    const asked = state.asked.length;
    await jobs();
    expect(state.asked.length).toBe(asked);
  });

  it("stops and asks when a lot of people would go at once", async () => {
    const s = await school();
    const names = Array.from({ length: 12 }, (_, i) => `p${String(i).padStart(2, "0")}`);
    const { form, state } = await workspace(names);
    await ok(await s.owner.post(s.api("directory"), form));
    await ok(
      await s.owner.post(s.api(`directory/runs/${String((await waiting())!.id)}`), { yes: true }),
    );
    expect(await members(s)).toHaveLength(13);
    t.mails.length = 0;
    state.staff = names.slice(0, 5);
    await nextDay();
    await jobs();
    expect(await members(s)).toHaveLength(13);
    const mail = t.mails.find((m) => m.subject.includes("needs a look"));
    expect(mail?.text).toContain("would remove 7 people");
    await ok(
      await s.owner.post(s.api(`directory/runs/${String((await waiting())!.id)}`), { yes: false }),
    );
    expect(await waiting()).toBeUndefined();
    expect(await members(s)).toHaveLength(13);
  });

  it("changes nothing when the list cannot be read, or comes back empty", async () => {
    const s = await school();
    const { form, state } = await workspace(["amir"]);
    await ok(await s.owner.post(s.api("directory"), form));
    await ok(
      await s.owner.post(s.api(`directory/runs/${String((await waiting())!.id)}`), { yes: true }),
    );
    t.mails.length = 0;
    state.status = 403;
    await nextDay();
    await jobs();
    await nextDay();
    await jobs();
    expect(await members(s)).toEqual(["amir member", "priya owner"]);
    expect(t.mails.filter((m) => m.subject.includes("needs a look"))).toHaveLength(1);
    const page = await (await s.owner.get(`/org/${s.org.slug}/directory`)).text();
    expect(page).toContain("we are not allowed to read this");
    state.status = 200;
    state.staff = [];
    expect((await s.owner.post(s.api("directory/read"))).status).toBe(409);
    expect(await members(s)).toEqual(["amir member", "priya owner"]);
  });

  it("does a long list a part at a time", async () => {
    const s = await school();
    const { form } = await workspace(Array.from({ length: 45 }, (_, i) => `q${i}`));
    await ok(await s.owner.post(s.api("directory"), form));
    const { said } = await ok(
      await s.owner.post(s.api(`directory/runs/${String((await waiting())!.id)}`), { yes: true }),
    );
    expect(said).toContain("5 more");
    expect(await members(s)).toHaveLength(41);
    await jobs();
    expect(await members(s)).toHaveLength(46);
  }, 20_000);

  it("reads Microsoft 365 groups", async () => {
    const s = await school();
    const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
    const at = `https://graph.microsoft.com/v1.0/groups/${id(3)}`;
    t.onFetch((url) => {
      if (url.startsWith("https://login.microsoftonline.com/")) {
        return Response.json({ access_token: "m" });
      }
      if (url.startsWith(`${at}?`)) return Response.json({ displayName: "All staff" });
      if (!url.startsWith(at)) return null;
      const user = (n: string, more = {}) => ({
        id: n,
        displayName: n,
        mail: null,
        userPrincipalName: `${n}@oakfield.example`,
        ...more,
      });
      return url.includes("skiptoken")
        ? Response.json({ value: [user("gone", { accountEnabled: false })] })
        : Response.json({
            value: [user("amir")],
            "@odata.nextLink": `${at}/transitiveMembers?$skiptoken=2`,
          });
    });
    const form = {
      source: "microsoft",
      tenant: id(1),
      clientId: id(2),
      secret: "s",
      groups: id(3),
    };
    await ok(await s.owner.post(s.api("directory"), form));
    expect((await waiting())!.changes).toMatchObject({
      add: ["amir@oakfield.example"],
      remove: [],
    });
  });

  it("reads a school's staff through Wonde, by work address only", async () => {
    const s = await school();
    t.onFetch((url, init) => {
      if (!url.startsWith("https://api.wonde.com/v1.0/schools/A1930499544/employees")) return null;
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer w");
      const staff = (id: string, emails: object) => ({
        id,
        forename: id,
        surname: "Khan",
        contact_details: { data: { emails } },
      });
      return Response.json({
        data: [
          staff("amir", { work: "amir@oakfield.example", home: "amir@home.example" }),
          staff("omar", { home: "omar@home.example" }),
        ],
        meta: { pagination: { next: null } },
      });
    });
    await ok(
      await s.owner.post(s.api("directory"), {
        source: "wonde",
        school: "A1930499544",
        secret: "w",
      }),
    );
    expect((await waiting())!.changes).toMatchObject({
      add: ["amir@oakfield.example"],
      skipped: [],
    });
  });

  it("is for owners, one list at a time, with useful messages", async () => {
    const s = await school();
    const tom = await person("tom@oakfield.example", s.org.id, "admin");
    const { form } = await workspace(["amir"]);
    expect((await tom.post(s.api("directory"), form)).status).toBe(403);
    const wrong = await s.owner.post(s.api("directory"), { ...form, secret: "nope" });
    expect(await body(wrong)).toMatchObject({ field: "secret" });
    await ok(await s.owner.post(s.api("directory"), form));
    expect((await s.owner.post(s.api("directory"), { source: "scim" })).status).toBe(409);
    await ok(await s.owner.post(s.api("directory/remove")));
    await ok(await s.owner.post(s.api("directory"), { source: "scim" }));
  });
});

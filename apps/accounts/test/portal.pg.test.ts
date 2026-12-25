import { describe, expect, it } from "vitest";
import { runDueJobs } from "../src/jobs";
import { ACCOUNTS, cookieFrom, json } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
type Person = Awaited<ReturnType<typeof t.person>>;
type Role = "owner" | "admin" | "member";

async function member(email: string, orgId: string | null, role: Role = "member") {
  const person = await t.person(email);
  await t.sql.query(`DELETE FROM organisation_member WHERE user_id = $1`, [person.id]);
  await t.sql.query(`DELETE FROM user_org_context WHERE user_id = $1`, [person.id]);
  await t.access().orgs.setPrincipal(person.id, "external");
  if (orgId) await t.access().orgs.addMember(orgId, person.id, role, null);
  return person;
}
/** A school with an owner, an admin and a member, and 3 seats for Live. */
async function school(seats: number | null = 5) {
  const org = await t.access().orgs.create({
    name: "Oakfield Academy",
    kind: "school",
    country: "GB",
    entitlements: [{ toolId: "live", seats }],
  });
  const owner = await member("priya@oakfield.example", org.id, "owner");
  const admin = await member("tom@oakfield.example", org.id, "admin");
  const grace = await member("grace@oakfield.example", org.id);
  t.mails.length = 0;
  const api = (path: string) => `/api/orgs/${org.id}/${path}`;
  return { org, owner, admin, grace, api };
}
const body = async <T = Record<string, string>>(res: Response) => (await res.json()) as T;
async function ok<T = Record<string, unknown>>(res: Response) {
  const answer = (await res.json()) as T;
  expect(res.status, JSON.stringify(answer)).toBeLessThan(300);
  return answer;
}
const stale = (p: Person) =>
  t.sql.query(`UPDATE "session" SET created_at = now() - interval '2 hours' WHERE user_id = $1`, [
    p.id,
  ]);
const actions = async () =>
  (await t.sql.query(`SELECT action FROM audit_log ORDER BY created_at`)).map((r) => r.action);
const jobs = () =>
  runDueJobs(
    { env: t.env, sql: t.sql, access: t.access(), fetch: t.fetch } as Parameters<
      typeof runDueJobs
    >[0],
    { force: true },
  );
const dns = (records: string[] | null) =>
  t.onFetch((url) =>
    url.startsWith("https://cloudflare-dns.com/")
      ? records
        ? Response.json({ Status: 0, Answer: records.map((data) => ({ data: `"${data}"` })) })
        : new Response("", { status: 500 })
      : null,
  );
const entitlements = async (p: Person) => (await t.access().orgs.resolve(p.id)).entitlements;

const PAGES = [
  ["", "Overview"],
  ["/people", "Invite people"],
  ["/groups", "New group"],
  ["/tools", "Ask for more seats"],
  ["/tools/live", "Who can open it"],
  ["/requests", "Nothing waiting"],
  ["/domains", "Add a domain"],
  ["/security", "Require two-step sign-in"],
  ["/branding", "Your sign-in page"],
  ["/settings", "Who we should contact"],
  ["/history", "Export"],
] as const;

describe("the organisation portal", () => {
  it("draws every page for an owner", async () => {
    const { org, owner } = await school();
    for (const [path, text] of PAGES) {
      const res = await owner.get(`/org/${org.slug}${path}`);
      const html = await res.text();
      expect(res.status, path).toBe(200);
      expect(html, path).toContain(text);
      expect(html, path).not.toMatch(/ style="|<script>/);
    }
    const home = await owner.get("/org");
    expect(home.headers.get("location")).toBe(`/org/${org.slug}`);
  });

  it("is closed to members, strangers, staff and other organisations", async () => {
    const { org, grace, api } = await school();
    const other = await t.access().orgs.create({ name: "Harbour", kind: "business" });
    const marcus = await member("marcus@harbour.example", other.id, "owner");
    const staff = await t.person("olive@staff.example", { roles: ["owner"] });
    for (const person of [grace, marcus, staff]) {
      expect((await person.get(`/org/${org.slug}`)).status).toBe(404);
      const res = await person.post(api("invites"), { emails: "x@example.com" });
      expect(res.status).toBe(404);
    }
    expect((await t.request(`/org/${org.slug}`)).status).toBe(302);
    expect((await t.request(api("invites"), json({}))).status).toBe(401);
  });

  it("refuses another site, and a suspended organisation", async () => {
    const { org, owner, api } = await school();
    const res = await t.request(
      api("groups"),
      json({ name: "Maths", kind: "class" }, "https://live.lifesmartfinance.com", owner.cookie),
    );
    expect(res.status).toBe(403);
    await t.access().orgs.setStatus(org.id, "suspended");
    expect((await owner.post(api("groups"), { name: "Maths", kind: "class" })).status).toBe(404);
  });

  it("invites several people at once, and says who it could not", async () => {
    const { org, admin, api } = await school();
    const res = await ok<{ sent: number; problems: string[] }>(
      await admin.post(api("invites"), {
        emails:
          "one@oakfield.example, TWO@oakfield.example\none@oakfield.example grace@oakfield.example",
        role: "member",
      }),
    );
    expect(res.sent).toBe(2);
    expect(res.problems[0]).toContain("already in the organisation");
    expect(t.mails.map((m) => m.to).sort()).toEqual([
      "one@oakfield.example",
      "two@oakfield.example",
    ]);
    const invites = (await t.access().orgs.get(org.id))!.invites;
    await ok(await admin.post(api(`invites/${invites[0]!.id}/resend`)));
    await ok(await admin.post(api(`invites/${invites[1]!.id}/cancel`)));
    expect((await t.access().orgs.get(org.id))!.invites).toHaveLength(1);
    expect((await admin.post(api("invites"), { emails: "nope" })).status).toBe(400);
  });

  it("lets only owners touch owners, and always keeps one", async () => {
    const { org, owner, admin, grace, api } = await school();
    expect((await admin.post(api(`members/${owner.id}`), { role: "member" })).status).toBe(400);
    expect((await admin.post(api(`members/${grace.id}`), { role: "owner" })).status).toBe(400);
    expect(
      (await admin.post(api("invites"), { emails: "a@b.example", role: "owner" })).status,
    ).toBe(400);
    expect(await body(await owner.post(api(`members/${owner.id}/remove`)))).toMatchObject({
      error: "LAST_OWNER",
    });
    await ok(await owner.post(api(`members/${admin.id}`), { role: "owner" }));
    await ok(await owner.post(api(`members/${owner.id}/remove`)));
    const members = (await t.access().orgs.get(org.id))!.members;
    expect(members.map((m) => m.role).sort()).toEqual(["member", "owner"]);
  });
});

describe("groups and seats", () => {
  it("shares a tool with a group, and the groups inside it", async () => {
    const { org, owner, grace, api } = await school();
    const leo = await member("leo@oakfield.example", org.id);
    const { next } = await ok<{ next: string }>(
      await owner.post(api("groups"), { name: "Maths", kind: "department" }),
    );
    const maths = next.split("/").pop()!;
    const made = await ok<{ next: string }>(
      await owner.post(api("groups"), { name: "9B", kind: "class", parentId: maths }),
    );
    const nineB = made.next.split("/").pop()!;
    await ok(await owner.post(api(`groups/${nineB}/people`), { userIds: [grace.id] }));
    await ok(await owner.post(api("tools/live/access"), { who: "some", groupIds: [maths] }));
    expect(await entitlements(grace)).toEqual(["live"]);
    expect(await entitlements(leo)).toEqual([]);
    expect(await entitlements(owner)).toEqual(["live"]);
    expect((await owner.get(`/org/${org.slug}/groups/${nineB}`)).status).toBe(200);
    // Leaving the group ends it, and so does leaving the organisation.
    await ok(await owner.post(api(`groups/${nineB}/people/${grace.id}`), { remove: true }));
    expect(await entitlements(grace)).toEqual([]);
  });

  it("never gives a tool to more people than it has seats", async () => {
    const { org, owner, grace, api } = await school(3);
    const leo = await member("leo@oakfield.example", null);
    await ok(await owner.post(api("tools/live/access"), { who: "some", userIds: [grace.id] }));
    await t.access().orgs.addMember(org.id, leo.id, "member", null);
    const { next } = await ok<{ next: string }>(
      await owner.post(api("groups"), { name: "9B", kind: "class" }),
    );
    const id = next.split("/").pop()!;
    await ok(
      await owner.post(api("tools/live/access"), {
        who: "some",
        userIds: [grace.id],
        groupIds: [id],
      }),
    );
    const full = await owner.post(api(`groups/${id}/people`), { userIds: [leo.id] });
    expect(full.status).toBe(409);
    expect(await body(full)).toMatchObject({ error: "SEAT_LIMIT" });
    expect((await owner.post(api("tools/live/access"), { who: "everyone" })).status).toBe(409);
    expect((await owner.post(api(`members/${leo.id}`), { role: "admin" })).status).toBe(409);
    expect(await entitlements(leo)).toEqual([]);
  });

  it("lets a group manager look after their own group and nothing else", async () => {
    const { org, owner, grace, api } = await school();
    const group = async (name: string) =>
      (await ok<{ next: string }>(await owner.post(api("groups"), { name, kind: "class" }))).next
        .split("/")
        .pop()!;
    const [mine, theirs] = [await group("9B"), await group("9C")];
    await ok(await owner.post(api(`groups/${mine}/people`), { userIds: [grace.id] }));
    expect((await grace.get(`/org/${org.slug}/groups`)).status).toBe(404);
    await ok(await owner.post(api(`groups/${mine}/people/${grace.id}`), { manager: true }));
    expect(await (await grace.get(`/org/${org.slug}/groups`)).text()).toContain("9B");
    expect((await grace.get(`/org/${org.slug}/groups/${theirs}`)).status).toBe(404);
    expect((await grace.get(`/org/${org.slug}/people`)).status).toBe(302);
    await ok(await grace.post(api(`groups/${mine}/people`), { userIds: [owner.id] }));
    expect((await grace.post(api(`groups/${theirs}/people`), { userIds: [owner.id] })).status).toBe(
      404,
    );
    for (const path of ["groups", "invites", `groups/${mine}/remove`]) {
      expect((await grace.post(api(path), { name: "X", kind: "class" })).status, path).toBe(403);
    }
    expect((await grace.post(api("history/export"))).status).toBe(403);
  });

  it("warns once at 80% of seats and once when full", async () => {
    const { org, api, owner } = await school(4);
    // Three of four is 75%, four is full.
    await jobs();
    expect(t.mails.filter((m) => /seats/.test(m.subject))).toHaveLength(0);
    await member("leo@oakfield.example", org.id);
    t.mails.length = 0;
    await jobs();
    await jobs();
    const warned = t.mails.filter((m) => /used 4 of 4 seats/.test(m.subject));
    expect(warned.map((m) => m.to).sort()).toEqual([
      "priya@oakfield.example",
      "tom@oakfield.example",
    ]);
    expect(
      await body(await owner.post(api("invites"), { emails: "new@oakfield.example" })),
    ).toMatchObject({ error: "NOT_INVITED" });
  });
});

describe("proving a domain", () => {
  const signUp = (email: string) =>
    t.request(
      "/api/auth/sign-up/email",
      json({ email, password: "correct horse battery staple", name: "New Person" }),
    );
  const membersOf = async (id: string) =>
    (await t.access().orgs.get(id))!.members.map((m) => m.email);

  it("needs the DNS record before anyone can join by email address", async () => {
    const { org, owner, api } = await school(null);
    await ok(await owner.post(api("domains"), { domain: "oakfield.example" }));
    expect((await owner.post(api("domains"), { domain: "gmail.com" })).status).toBe(400);
    expect((await owner.post(api("joining"), { signupPolicy: "domain" })).status).toBe(400);
    dns(null);
    expect((await owner.post(api("domains/check"), { domain: "oakfield.example" })).status).toBe(
      409,
    );
    dns(["v=spf1 -all"]);
    expect((await owner.post(api("domains/check"), { domain: "oakfield.example" })).status).toBe(
      409,
    );
    const token = (await t.access().orgs.get(org.id))!.domains[0]!.token!;
    dns([`lifesmart-verify=${token}`]);
    await ok(await owner.post(api("domains/check"), { domain: "oakfield.example" }));
    await ok(await owner.post(api("joining"), { signupPolicy: "domain" }));

    // Typing the address is not enough: the inbox has to be theirs.
    t.mails.length = 0;
    expect((await signUp("new@oakfield.example")).status).toBe(200);
    expect(await membersOf(org.id)).not.toContain("new@oakfield.example");
    const mail = t.mails.find((m) => m.to === "new@oakfield.example")!;
    const link = /https?:\/\/\S+verify\S+/.exec(mail.text)![0];
    const done = await t.request(link.replace(ACCOUNTS, ""));
    expect(done.status).toBeLessThan(400);
    expect(await membersOf(org.id)).toContain("new@oakfield.example");
  });

  it("cannot be claimed by two organisations", async () => {
    const { org, owner, api } = await school();
    const other = await t.access().orgs.create({
      name: "Copycat",
      kind: "school",
      domains: ["oakfield.example"],
    });
    await ok(await owner.post(api("domains"), { domain: "oakfield.example" }));
    await t.access().orgs.verifyDomain(org.id, "oakfield.example", "dns");
    await expect(
      t.access().orgs.verifyDomain(other.id, "oakfield.example", "dns"),
    ).rejects.toMatchObject({ code: "DOMAIN_TAKEN" });
  });

  it("keeps checking, forgives a DNS outage, and gives up after a week without the record", async () => {
    const { org, owner, api } = await school();
    await ok(await owner.post(api("domains"), { domain: "oakfield.example" }));
    const domain = async () => (await t.access().orgs.get(org.id))!.domains[0]!;
    dns([`lifesmart-verify=${(await domain()).token}`]);
    await jobs();
    expect((await domain()).verifiedBy).toBe("dns");
    dns(null);
    for (let day = 0; day < 8; day += 1) await jobs();
    expect((await domain()).verifiedAt).not.toBeNull();
    dns([]);
    for (let day = 0; day < 6; day += 1) await jobs();
    expect((await domain()).verifiedAt).not.toBeNull();
    t.mails.length = 0;
    await jobs();
    expect((await domain()).verifiedAt).toBeNull();
    expect(t.mails.some((m) => m.to === owner.email && /oakfield\.example/.test(m.subject))).toBe(
      true,
    );
    expect(await actions()).toContain("org.domain.lost");
  });

  it("asks for a fresh sign-in to remove one, and puts joining back to invitations", async () => {
    const { org, owner, api } = await school();
    await t.access().orgs.addDomain(org.id, "oakfield.example");
    await t.access().orgs.verifyDomain(org.id, "oakfield.example", "staff");
    await ok(await owner.post(api("joining"), { signupPolicy: "domain" }));
    await stale(owner);
    const res = await owner.post(api("domains/remove"), { domain: "oakfield.example" });
    expect(await body(res)).toMatchObject({ error: "STEP_UP_REQUIRED" });
    await t.sql.query(`UPDATE "session" SET created_at = now()`);
    await ok(await owner.post(api("domains/remove"), { domain: "oakfield.example" }));
    expect((await t.access().orgs.get(org.id))!.signupPolicy).toBe("invite");
  });
});

describe("requests", () => {
  it("lets someone ask for a tool and an admin give it to them", async () => {
    const { owner, grace, admin, api } = await school();
    await ok(await owner.post(api("tools/live/access"), { who: "some" }));
    const home = await (await grace.get("/")).text();
    const app = /\/api\/me\/apps\/([a-z-]+)\/request-access/.exec(home)![1]!;
    const listed = await body<{ apps: { id: string; toolId: string; locked: boolean }[] }>(
      await grace.get("/api/me/apps"),
    );
    const live = listed.apps.find((a) => a.toolId === "live" && a.locked)!;
    expect(app).toBeTruthy();
    const ask = `/api/me/apps/${live.id}/request-access`;
    await ok(await grace.post(ask, { reason: "For Year 9" }));
    expect(t.mails.map((m) => m.to)).toContain(admin.email);
    expect(t.mails[0]!.text).toContain("For Year 9");
    // Asking twice does not email everyone twice.
    const sent = t.mails.length;
    await ok(await grace.post(ask));
    expect(t.mails).toHaveLength(sent);
    const [row] = await t.sql.query(`SELECT id FROM access_request`);
    await ok(
      await admin.post(api(`access-requests/${row!.id}`), { approve: true, reply: "Enjoy" }),
    );
    expect(await entitlements(grace)).toEqual(["live"]);
    expect(t.mails.at(-1)).toMatchObject({ to: grace.email });
    expect(t.mails.at(-1)!.text).toContain("Enjoy");
    expect((await admin.post(api(`access-requests/${row!.id}`), { approve: false })).status).toBe(
      404,
    );
  });

  it("cannot be answered from another organisation", async () => {
    const { owner, grace, org } = await school();
    await t.sql.query(
      `INSERT INTO access_request (id, user_id, organisation_id, app_id, app_name, tool_id)
       VALUES ('r1', $1, $2, 'live', 'Live', 'live')`,
      [grace.id, org.id],
    );
    const other = await t.access().orgs.create({ name: "Harbour", kind: "business" });
    const marcus = await member("marcus@harbour.example", other.id, "owner");
    const res = await marcus.post(`/api/orgs/${other.id}/access-requests/r1`, { approve: true });
    expect(res.status).toBe(404);
    expect(owner.id).toBeTruthy();
  });

  it("sends seat requests to LifeSmart, and approving one adds the seats", async () => {
    const { org, owner, api } = await school(5);
    const olive = await t.person("olive@staff.example", { roles: ["owner"] });
    t.mails.length = 0;
    const ask = { kind: "seats", toolId: "live", seats: 60, note: "New classes" };
    await ok(await owner.post(api("requests"), ask));
    expect(t.mails).toMatchObject([{ to: "olive@staff.example" }]);
    expect(await body(await owner.post(api("requests"), ask))).toMatchObject({
      error: "ALREADY_ASKED",
    });
    const page = await (await olive.get("/admin/requests")).text();
    expect(page).toContain("Oakfield Academy asked for 60 seats");
    const [row] = await t.sql.query(`SELECT id FROM organisation_request`);
    await ok(await olive.post(`/api/admin/requests/org/${row!.id}`, { approve: true }));
    expect((await t.access().orgs.get(org.id))!.entitlements[0]).toMatchObject({
      seats: 60,
      status: "active",
    });
    expect(t.mails.at(-1)).toMatchObject({ to: owner.email });
    await ok(await owner.post(api("requests"), { kind: "renewal", toolId: "live" }));
    const [renewal] = await t.sql.query(
      `SELECT id FROM organisation_request WHERE kind = 'renewal'`,
    );
    const path = `/api/admin/requests/org/${renewal!.id}`;
    expect((await olive.post(path, { approve: true })).status).toBe(400);
    await ok(await olive.post(path, { approve: true, endsAt: "2030-07-31" }));
    expect((await t.access().orgs.get(org.id))!.entitlements[0]!.endsAt?.getUTCFullYear()).toBe(
      2030,
    );
  });

  it("keeps a tool open through its grace days, then closes it", async () => {
    const { org, grace } = await school();
    const ends = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const save = (endsAt: string, graceDays: number) =>
      t.access().orgs.upsertEntitlement(org.id, {
        toolId: "live",
        status: "active",
        seats: 5,
        startsAt: null,
        endsAt,
        graceDays,
      });
    const claim = async () =>
      (await body<{ entitlements: string[] }>(await grace.get("/api/session"))).entitlements;
    await save(ends(-3), 7);
    expect(await claim()).toEqual(["live"]);
    await save(ends(-8), 7);
    expect(await claim()).toEqual([]);
  });
});

describe("sign-in rules", () => {
  const RULES = {
    requireMfa: false,
    password: true,
    google: true,
    networks: "",
    maxHours: null,
    idleMinutes: null,
    passwordMin: null,
  };
  const from = (ip: string) => ({ "cf-connecting-ip": ip });
  const post = (p: Person, path: string, values: unknown, ip = "203.0.113.9") => {
    const init = json(values, ACCOUNTS, p.cookie);
    return t.request(path, { ...init, headers: { ...init.headers, ...from(ip) } });
  };
  const signIn = (email: string, password: string, ip = "203.0.113.9") => {
    const init = json({ email, password });
    return t.request("/api/auth/sign-in/email", {
      ...init,
      headers: { ...init.headers, ...from(ip) },
    });
  };

  it("can only be changed by an owner who has just signed in", async () => {
    const { owner, admin, api } = await school();
    expect((await admin.post(api("security"), RULES)).status).toBe(403);
    await stale(owner);
    expect(await body(await owner.post(api("security"), RULES))).toMatchObject({
      error: "STEP_UP_REQUIRED",
    });
  });

  it("will not let someone lock themselves out", async () => {
    const { owner, api } = await school();
    const res = await post(owner, api("security"), { ...RULES, networks: "198.51.100.0/24" });
    expect(await body(res)).toMatchObject({ field: "networks" });
    expect(
      await body(await post(owner, api("security"), { ...RULES, password: false, google: false })),
    ).toMatchObject({ field: "google" });
    expect(
      await body(await post(owner, api("security"), { ...RULES, networks: "0.0.0.0/0" })),
    ).toMatchObject({ field: "networks" });
  });

  it("limits where people sign in from", async () => {
    const { owner, grace, api } = await school();
    await ok(await post(owner, api("security"), { ...RULES, networks: "203.0.113.0/24" }));
    expect((await signIn(grace.email, grace.password)).status).toBe(200);
    const away = await signIn(grace.email, grace.password, "198.51.100.7");
    expect(away.status).toBe(403);
    expect((await body(away)).message).toContain("Oakfield Academy");
  });

  it("can turn passwords off", async () => {
    const { owner, grace, api } = await school();
    await ok(await post(owner, api("security"), { ...RULES, password: false }));
    const res = await signIn(grace.email, grace.password);
    expect(res.status).toBe(403);
    expect((await body(res)).message).toContain("does not allow passwords");
  });

  it("asks for a longer password", async () => {
    const { owner, grace, api } = await school();
    await ok(await post(owner, api("security"), { ...RULES, passwordMin: 20 }));
    const change = (newPassword: string) =>
      grace.post("/api/auth/change-password", { currentPassword: grace.password, newPassword });
    const short = await change("plum tractor 88");
    expect(short.status).toBe(400);
    expect((await body(short)).message).toContain("20");
    expect((await change("plum tractor seventy eight")).status).toBe(200);
  });

  it("ends sessions that are older than allowed", async () => {
    const { owner, grace, api } = await school();
    await ok(await post(owner, api("security"), { ...RULES, maxHours: 1 }));
    expect((await grace.get("/")).status).toBe(200);
    await stale(grace);
    const cookie = grace.cookie
      .split("; ")
      .filter((part) => !part.includes("session_data"))
      .join("; ");
    expect((await t.request("/", { headers: { cookie } })).status).toBe(302);
  });

  it("requires a second step, with time to set it up, and applies a trust's rules to its schools", async () => {
    const { org, owner } = await school();
    const trust = await t.access().orgs.create({ name: "Riverside Trust", kind: "trust" });
    await t.access().orgs.update(org.id, { parentId: trust.id });
    const tess = await member("tess@riverside.example", trust.id, "owner");
    const save = (schools: boolean) =>
      post(tess, `/api/orgs/${trust.id}/security`, { ...RULES, requireMfa: true, schools });
    await ok(await save(false));
    expect(await (await owner.get("/")).text()).not.toContain("Two-step sign-in is required");
    await ok(await save(true));
    expect(await (await owner.get("/")).text()).toContain(
      "Two-step sign-in is required by your organisation",
    );
    expect(await (await owner.get("/access")).text()).toContain("Sign-in rules");
  });
});

describe("a trust and its schools", () => {
  async function trust() {
    const made = await school();
    const parent = await t.access().orgs.create({ name: "Riverside Trust", kind: "trust" });
    await t.access().orgs.update(made.org.id, { parentId: parent.id });
    const tess = await member("tess@riverside.example", parent.id, "owner");
    return { ...made, parent, tess };
  }

  it("looks but does not touch, unless the school says so", async () => {
    const { org, owner, parent, tess, api } = await trust();
    const schools = await (await tess.get(`/org/${parent.slug}/schools`)).text();
    expect(schools).toContain("Oakfield Academy");
    expect(await (await tess.get(`/org/${org.slug}/people`)).text()).not.toContain("Invite people");
    const group = { name: "9B", kind: "class" };
    expect((await tess.post(api("groups"), group)).status).toBe(403);
    expect((await tess.post(api("trust-access"), { trustAccess: "manage" })).status).toBe(403);
    await ok(await owner.post(api("trust-access"), { trustAccess: "manage" }));
    await ok(await tess.post(api("groups"), group));
    expect((await tess.post(api("trust-access"), { trustAccess: "none" })).status).toBe(400);
    const log = await (await owner.get(`/org/${org.slug}/history`)).text();
    expect(log).toContain("tess@riverside.example");
    await ok(await owner.post(api("trust-access"), { trustAccess: "none" }));
    expect((await tess.get(`/org/${org.slug}`)).status).toBe(404);
    expect(await (await tess.get(`/org/${parent.slug}/history`)).text()).not.toContain("priya@");
  });
});

describe("history", () => {
  it("shows what staff did, leaves out other organisations and addresses, and exports safely", async () => {
    const { org, owner, api } = await school();
    const olive = await t.person("olive@staff.example", { roles: ["owner"] });
    const other = await t.access().orgs.create({ name: "Harbour", kind: "business" });
    await ok(await olive.post(`/api/admin/orgs/${org.id}/domains`, { domain: "oak.example" }));
    await ok(
      await olive.post(`/api/admin/orgs/${other.id}/domains`, { domain: "harbour.example" }),
    );
    await ok(await olive.post(`/api/admin/orgs/${org.id}/notes`, { body: "Chase the invoice" }));
    await ok(await owner.post(api("groups"), { name: "=1+1", kind: "class" }));
    const html = await (await owner.get(`/org/${org.slug}/history`)).text();
    expect(html).toContain("oak.example");
    expect(html).toContain(">LifeSmart</span>");
    expect(html).not.toMatch(/harbour\.example|Chase the invoice/);
    const res = await owner.post(api("history/export?kind=people"));
    const csv = await res.text();
    expect(res.status).toBe(200);
    expect(csv).toContain("'=1+1");
    expect(csv).not.toContain("oak.example");
    expect(await actions()).toContain("org.history.exported");
  });
});

describe("branding", () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3]);

  it("shows on the sign-in page, in emails and in the account", async () => {
    const { org, owner, grace, api } = await school();
    const upload = (bytes: Uint8Array, type = "image/png") =>
      t.request(api("logo"), {
        method: "POST",
        headers: { origin: ACCOUNTS, cookie: owner.cookie, "content-type": type },
        body: bytes as unknown as BodyInit,
      });
    expect((await upload(new TextEncoder().encode("<svg onload=alert(1)>"))).status).toBe(400);
    expect((await upload(new Uint8Array(300 * 1024))).status).toBe(413);
    await ok(await upload(PNG));
    const brand = {
      displayName: "Oakfield",
      colour: "#7A1F3D",
      replyTo: "office@oakfield.example",
    };
    await ok(await owner.post(api("brand"), brand));
    expect((await owner.post(api("brand"), { colour: "red;}" })).status).toBe(400);

    const page = await t.request(`/o/${org.slug}`);
    const html = await page.text();
    expect(html).toContain("Sign in to Oakfield");
    const logo = /src="(\/brand\/org\/[^"]+)"/.exec(html)![1]!;
    const served = await t.request(logo);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);
    const css = await t.request("/brand/theme/7a1f3d.css");
    expect(html).toContain("/brand/theme/7a1f3d.css");
    expect(css.headers.get("content-type")).toContain("text/css");
    expect((await t.request("/brand/theme/7a1f3d;x.css")).status).toBe(404);
    expect((await t.request("/o/nobody")).status).toBe(302);
    expect(await (await grace.get("/")).text()).toContain("/brand/theme/7a1f3d.css");

    await ok(await owner.post(api("invites"), { emails: "new@oakfield.example" }));
    const mail = t.mails.at(-1)! as unknown as Record<string, string>;
    expect(mail.html).toContain(`${ACCOUNTS}${logo}`);
    expect(mail.html).toContain("Sent by LifeSmart for Oakfield");
    expect(mail.reply_to).toBe("office@oakfield.example");
  });

  it("lets an organisation word its own welcome", async () => {
    const { org, owner, api } = await school();
    const words = {
      subject: "Welcome to {{organisation}}",
      heading: "Hello {{name}}",
      body: "Ask Bea if you are stuck.",
      button: "Start",
    };
    expect(
      (await owner.post(api("emails/org_welcome"), { ...words, body: "{{password}}" })).status,
    ).toBe(400);
    expect((await owner.post(api("emails/password_reset"), words)).status).toBe(404);
    await ok(await owner.post(api("emails/org_welcome"), words));
    await ok(await owner.post(api("invites"), { emails: "new@oakfield.example" }));
    const token = /token=([^\s&"]+)/.exec(t.mails.at(-1)!.text)![1]!;
    t.mails.length = 0;
    const init = json({
      email: "new@oakfield.example",
      name: "Nia New",
      password: "correct horse battery staple",
    });
    const res = await t.request("/api/auth/sign-up/email", {
      ...init,
      headers: { ...init.headers, "x-lifesmart-invite": decodeURIComponent(token) },
    });
    expect(res.status).toBe(200);
    expect(cookieFrom(res)).toBeTruthy();
    expect((await t.access().orgs.get(org.id))!.members).toHaveLength(4);
    const welcome = t.mails.find((m) => /^Welcome/.test(m.subject));
    expect(welcome?.text).toContain("Ask Bea");
  });
});

describe("staff", () => {
  it("can prove a domain by hand with a reason, and set contacts", async () => {
    const { org } = await school();
    const olive = await t.person("olive@staff.example", { roles: ["owner"] });
    const base = `/api/admin/orgs/${org.id}`;
    await ok(await olive.post(`${base}/domains`, { domain: "oak.example" }));
    expect((await olive.post(`${base}/domains/oak.example/verify`, {})).status).toBe(400);
    await ok(
      await olive.post(`${base}/domains/oak.example/verify`, { reason: "Called the office" }),
    );
    await ok(
      await olive.post(`${base}/contacts`, {
        accountManager: "olive@staff.example",
        "billing.email": "bursar@oak.example",
      }),
    );
    expect(
      (await olive.post(`${base}/contacts`, { accountManager: "priya@oakfield.example" })).status,
    ).toBe(400);
    for (const tab of ["domains", "tools", "settings", "history"]) {
      const res = await olive.get(`/admin/orgs/${org.id}?tab=${tab}`);
      expect(res.status, tab).toBe(200);
    }
    const settings = await (await olive.get(`/admin/orgs/${org.id}?tab=settings`)).text();
    expect(settings).toContain("bursar@oak.example");
  });
});

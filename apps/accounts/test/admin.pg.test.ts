import { describe, expect, it } from "vitest";
import { runDueJobs } from "../src/jobs";
import { verifyClientSecret } from "../src/oidc";
import { json } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
type Person = Awaited<ReturnType<typeof t.person>>;

const owner = () => t.person("olive@staff.example", { name: "Olive Owner", roles: ["owner"] });
const viewer = () => t.person("vik@staff.example", { name: "Vik Viewer", roles: ["viewer"] });
/** Someone outside LifeSmart, in an organisation. */
async function outsider(email = "priya@oakfield.example", name = "Priya Shah") {
  const person = await t.person(email, { name });
  await t.sql.query(`DELETE FROM organisation_member WHERE user_id = $1`, [person.id]);
  await t.access().orgs.setPrincipal(person.id, "external");
  return person;
}
const school = (name = "Oakfield Academy") =>
  t.access().orgs.create({ name, kind: "school", country: "GB" });
const stale = (p: Person) =>
  t.sql.query(`UPDATE "session" SET created_at = now() - interval '2 hours' WHERE user_id = $1`, [
    p.id,
  ]);
const data = async <T = Record<string, unknown>>(res: Response | Promise<Response>) =>
  (await (await res).json()) as T;
const ok = async <T = Record<string, unknown>>(res: Response | Promise<Response>) => {
  const answer = await res;
  const body = (await answer.json()) as T;
  expect(answer.status, JSON.stringify(body)).toBeLessThan(300);
  return body;
};
const actions = async () =>
  (await t.sql.query(`SELECT action FROM audit_log ORDER BY created_at`)).map((r) => r.action);

const PAGES = [
  ["/admin", "Hello, Olive"],
  ["/admin/users", "People"],
  ["/admin/invites", "Invite someone"],
  ["/admin/roles", "Access levels"],
  ["/admin/support", "Support requests"],
  ["/admin/orgs", "Oakfield Academy"],
  ["/admin/orgs/new", "Create organisation"],
  ["/admin/domains", "Allowed domains"],
  ["/admin/audit", "Account created"],
  ["/admin/emails", "Email log"],
  ["/admin/emails?tab=delivery", "Addresses we do not write to"],
  ["/admin/insights", "People signing in"],
  ["/admin/clients", "Connected apps"],
  ["/admin/clients/new", "Connect app"],
  ["/admin/keys", "API keys"],
  ["/admin/flags", "Feature flags"],
  ["/admin/notices", "Maintenance mode"],
  ["/admin/templates", "Reset your password"],
  ["/admin/templates/invite", "Save wording"],
  ["/admin/onboarding", "First day"],
  ["/admin/system", "Background jobs"],
  ["/admin/design", "Buttons"],
] as const;

describe("the staff console", () => {
  it("draws every page for an owner", async () => {
    const olive = await owner();
    await school();
    for (const [path, text] of PAGES) {
      const res = await olive.get(path);
      const html = await res.text();
      expect(res.status, path).toBe(200);
      expect(html, path).toContain(text);
      // The CSP forbids inline styles and scripts, so none may be written.
      expect(html, path).not.toMatch(/<style|\sstyle="|\son[a-z]+="/);
    }
  });

  it("draws every tab of a person and an organisation", async () => {
    const olive = await owner();
    const priya = await outsider();
    const org = await school();
    await t.access().orgs.addMember(org.id, priya.id, "owner", olive.id);
    for (const tab of ["", "access", "sign-in", "history", "notes"]) {
      const html = await (await olive.get(`/admin/users/${priya.id}?tab=${tab}`)).text();
      expect(html).toContain("Priya Shah");
    }
    for (const tab of ["", "domains", "tools", "settings", "history", "notes"]) {
      const html = await (await olive.get(`/admin/orgs/${org.id}?tab=${tab}`)).text();
      expect(html).toContain("Oakfield Academy");
    }
    const people = await (await olive.get(`/admin/orgs/${org.id}`)).text();
    expect(people).toContain("Priya Shah");
  });

  it("shows a viewer only what their level allows", async () => {
    const vik = await viewer();
    const home = await vik.get("/admin");
    expect(home.status).toBe(403);
    const pages = await t.person("sam@staff.example", { roles: ["staff"] });
    const html = await (await pages.get("/admin")).text();
    expect(html).toContain('href="/admin/invites"');
    expect(html).not.toContain('href="/admin/flags"');
    expect((await pages.get("/admin/flags")).status).toBe(403);
    expect((await pages.get("/admin/clients/new")).status).toBe(403);
  });

  it("keeps people outside LifeSmart out, and sends strangers to sign in", async () => {
    const priya = await outsider();
    expect((await priya.get("/admin")).status).toBe(403);
    const res = await t.request("/admin/users?q=ada");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      `/sign-in?redirect=${encodeURIComponent("/admin/users?q=ada")}`,
    );
  });

  it("answers a missing record with a 404 page", async () => {
    const olive = await owner();
    for (const path of ["/admin/users/nobody", "/admin/orgs/nothing", "/admin/clients/none"]) {
      expect((await olive.get(path)).status, path).toBe(404);
    }
  });

  it("asks who it is after an hour away", async () => {
    const olive = await owner();
    await stale(olive);
    const cookie = olive.cookie.replace(/[^;]*session_data=[^;]*;?/, "");
    const visit = async () => (await t.request("/admin/users", { headers: { cookie } })).text();
    expect(await visit()).toContain("You have been away for a while");
    await t.request(
      "/api/me/step-up",
      json({ method: "password", value: olive.password }, undefined, cookie),
    );
    expect(await visit()).toContain("Everyone with a LifeSmart account");
    // Once in, moving about does not ask again.
    await t.sql.query(`UPDATE session SET created_at = now() - interval '3 hours'`);
    await t.sql.query(`DELETE FROM step_up`).catch(() => null);
    expect(await visit()).toContain("Everyone with a LifeSmart account");
  });

  it("asks for proof again before a powerful change", async () => {
    const olive = await owner();
    const sam = await t.person("sam@staff.example");
    await stale(olive);
    const res = await olive.post(`/api/admin/users/${sam.id}/roles`, { accessLevel: "admin" });
    expect(res.status).toBe(403);
    expect(await data(res)).toMatchObject({ error: "STEP_UP_REQUIRED" });
  });
});

describe("people", () => {
  it("finds people by their organisation and by a tag", async () => {
    const olive = await owner();
    const priya = await outsider();
    const org = await school();
    await t.access().orgs.addMember(org.id, priya.id, "owner", olive.id);
    await ok(olive.post(`/api/admin/users/${priya.id}/tags`, { tag: "Key account" }));
    for (const query of ["organisation=oakfield", "tag=key-account"]) {
      const list = await ok<{ users: { email: string; organisation: string }[] }>(
        olive.get(`/api/admin/users?${query}`),
      );
      expect(list.users.map((u) => u.email)).toEqual([priya.email]);
      expect(list.users[0]!.organisation).toBe("Oakfield Academy");
    }
  });

  it("does not list people from schools as missing an access level", async () => {
    const olive = await owner();
    await outsider();
    await t.person("new@staff.example");
    const home = await ok<{ usersWithoutRoles: { email: string }[] }>(olive.get("/api/admin/home"));
    expect(home.usersWithoutRoles.map((u) => u.email)).toEqual(["new@staff.example"]);
  });

  it("changes many people at once, and can be undone", async () => {
    const olive = await owner();
    const sam = await t.person("sam@staff.example");
    const ines = await t.person("ines@staff.example");
    const res = await ok<{ said: string; undo: { path: string; body: unknown } }>(
      olive.post("/api/admin/users/bulk", {
        action: "disable",
        ids: [sam.id, ines.id, olive.id],
        reason: "Contract ended",
      }),
    );
    expect(res.said).toMatch(/^2 people disabled\. 1 person skipped/);
    const off = `SELECT count(*)::int AS n FROM "user" WHERE banned`;
    expect((await t.sql.query(off))[0]!.n).toBe(2);
    await ok(olive.post(res.undo.path, res.undo.body));
    expect((await t.sql.query(off))[0]!.n).toBe(0);
  });

  it("exports what the filters show, safely for a spreadsheet", async () => {
    const olive = await owner();
    await t.person("evil@staff.example", { name: "=HYPERLINK(1)" });
    const res = await olive.post("/api/admin/users/export", { query: "q=evil" });
    expect(res.headers.get("content-type")).toContain("text/csv");
    const lines = (await res.text()).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).not.toMatch(/^"?=/);
    expect(await actions()).toContain("users.exported");
  });

  it("closes an account on its leaving date and keeps its history", async () => {
    const olive = await owner();
    const sam = await t.person("sam@staff.example", { roles: ["staff"] });
    const leavesAt = new Date(Date.now() + 86_400_000).toISOString();
    await ok(
      olive.post(`/api/admin/users/${sam.id}/leaving`, {
        date: leavesAt.slice(0, 10),
        reason: "New job",
      }),
    );
    const jobs = () =>
      runDueJobs(
        {
          sql: t.sql,
          env: t.env,
          access: t.access(),
          auth: t.auth(),
          fetch: t.fetch,
        } as Parameters<typeof runDueJobs>[0],
        { force: true },
      );
    await jobs();
    expect(await data(sam.get("/api/session"))).toMatchObject({ authenticated: true });
    await t.sql.query(`UPDATE user_lifecycle SET leaves_at = now() - interval '1 minute'`);
    await jobs();
    const [row] = await t.sql.query(`SELECT banned FROM "user" WHERE id = $1`, [sam.id]);
    expect(row!.banned).toBe(true);
    expect(await t.access().getUserRoleIds(sam.id)).toEqual([]);
    expect(await actions()).toContain("user.offboarded");
  });
});

describe("viewing someone's account", () => {
  it("shows their pages, says so, and changes nothing", async () => {
    const olive = await owner();
    const priya = await outsider();
    const none = await olive.post(`/api/admin/users/${priya.id}/view-as`, { reason: "" });
    expect(none.status).toBe(400);
    await ok(
      olive.post(`/api/admin/users/${priya.id}/view-as`, { reason: "Cannot see her tools" }),
    );

    const html = await (await olive.get("/profile")).text();
    expect(html).toContain("You are viewing Priya Shah");
    expect(html).toContain('value="Priya Shah"');
    const change = await olive.post("/api/me/display", { textSize: "large" });
    expect(change.status).toBe(403);
    expect(await data(change)).toMatchObject({ error: "READ_ONLY" });

    await ok(olive.post("/api/admin/view-as/stop"));
    expect(await (await olive.get("/profile")).text()).not.toContain("You are viewing");
    expect(await actions()).toEqual(expect.arrayContaining(["view_as.started", "view_as.ended"]));
  });

  it("keeps an owner's account private from admins, and is not offered to staff", async () => {
    const olive = await owner();
    const adam = await t.person("adam@staff.example", { roles: ["admin"] });
    const sam = await t.person("sam@staff.example", { roles: ["staff"] });
    const ask = (p: Person) =>
      p.post(`/api/admin/users/${olive.id}/view-as`, { reason: "Having a look" });
    expect(await data(ask(adam))).toMatchObject({ error: "OWNER_ONLY" });
    expect((await ask(sam)).status).toBe(403);
  });
});

describe("organisations", () => {
  it("creates one with tools, domains and a first person in one go", async () => {
    const olive = await owner();
    const made = await ok<{ organisation: { id: string }; next: string }>(
      olive.post("/api/admin/orgs", {
        name: "Riverside High",
        kind: "school",
        country: "GB",
        signupPolicy: "invite",
        toolList: ["live", "home"],
        toolStatus: "trial",
        domains: "riverside.example, riverside.sch.example",
        firstEmail: "head@riverside.example",
        firstName: "Hana Head",
      }),
    );
    expect(made.next).toBe(`/admin/orgs/${made.organisation.id}`);
    const org = (await t.access().orgs.get(made.organisation.id))!;
    expect(org.entitlements.map((e) => [e.toolId, e.status])).toEqual(
      expect.arrayContaining([
        ["live", "trial"],
        ["home", "trial"],
      ]),
    );
    expect(org.domains).toHaveLength(2);
    expect(org.invites[0]).toMatchObject({ email: "head@riverside.example", role: "owner" });
    expect(t.mails.at(-1)!.to).toBe("head@riverside.example");
  });

  it("filters by tag and exports", async () => {
    const olive = await owner();
    const org = await school();
    await school("Hill Top");
    await ok(olive.post(`/api/admin/orgs/${org.id}/tags`, { tag: "pilot" }));
    const list = await ok<{ organisations: { name: string }[] }>(
      olive.get("/api/admin/orgs?tag=pilot"),
    );
    expect(list.organisations.map((o) => o.name)).toEqual(["Oakfield Academy"]);
    const csv = await (await olive.post("/api/admin/orgs/export?kind=school")).text();
    expect(csv).toContain("Hill Top");
    expect(csv).not.toContain("LifeSmart,");
  });

  it("warns owners once before a tool ends", async () => {
    const olive = await owner();
    const priya = await outsider();
    const org = await school();
    await t.access().orgs.addMember(org.id, priya.id, "owner", olive.id);
    const endsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await t.access().orgs.upsertEntitlement(org.id, { toolId: "live", status: "trial", endsAt });
    const { warnToolsEnding } = await import("../src/admin/reminders");
    const ctx = { sql: t.sql, env: t.env, access: t.access(), auth: t.auth(), fetch: t.fetch };
    await warnToolsEnding(ctx as never);
    await warnToolsEnding(ctx as never);
    const sent = t.mails.filter((m) => m.to === priya.email && /end/i.test(m.subject));
    expect(sent).toHaveLength(1);
  });
});

describe("support requests", () => {
  it("answers one by email and closes it", async () => {
    const olive = await owner();
    const priya = await outsider();
    await ok(priya.post("/api/me/support", { topic: "other", message: "The quiz will not open." }));
    const open = await ok<{ requests: { id: string; message: string }[] }>(
      olive.get("/api/admin/support?status=open"),
    );
    expect(await (await olive.get("/admin/support")).text()).toContain("The quiz will not open.");
    await ok(
      olive.post(`/api/admin/support/${open.requests[0]!.id}`, {
        status: "closed",
        reply: "It is fixed now.",
      }),
    );
    expect(t.mails.at(-1)).toMatchObject({ to: priya.email });
    expect(t.mails.at(-1)!.text).toContain("It is fixed now.");
    expect(await (await olive.get("/admin/support")).text()).toContain("No open requests");
  });
});

describe("feature flags", () => {
  it("turns a feature on for the right people only", async () => {
    const olive = await owner();
    const sam = await t.person("sam@staff.example", { roles: ["staff"] });
    const flags = async (p: Person) =>
      (await ok<{ flags: string[] | Record<string, boolean> }>(p.get("/api/me/flags"))).flags;
    await ok(
      olive.post("/api/admin/flags", { create: true, key: "new-home", description: "New home" }),
    );
    expect(JSON.stringify(await flags(sam))).not.toContain('new-home":true');
    await ok(olive.post("/api/admin/flags", { key: "new-home", enabled: true, levels: ["staff"] }));
    expect(await flags(sam)).toMatchObject(
      Array.isArray(await flags(sam)) ? ["new-home"] : { "new-home": true },
    );
    expect(JSON.stringify(await flags(olive))).not.toMatch(/new-home"(:true|[,\]])/);
  });

  it("refuses a name the code could not use", async () => {
    const olive = await owner();
    const res = await olive.post("/api/admin/flags", {
      create: true,
      key: "New Home!",
      description: "x",
    });
    expect(res.status).toBe(400);
  });
});

describe("notices and maintenance", () => {
  it("shows a notice to the people it is for, until it is taken down", async () => {
    const olive = await owner();
    const priya = await outsider();
    await ok(
      olive.post("/api/admin/notices", {
        kind: "incident",
        audience: "signed-in",
        message: "The quiz is slow today.",
      }),
    );
    expect(await (await priya.get("/")).text()).toContain("The quiz is slow today.");
    expect(await (await t.request("/sign-in")).text()).not.toContain("The quiz is slow today.");
    const { notices } = await ok<{ notices: { id: string }[] }>(olive.get("/api/admin/notices"));
    await ok(olive.post(`/api/admin/notices/${notices[0]!.id}/end`));
    expect(await (await priya.get("/")).text()).not.toContain("The quiz is slow today.");
  });

  it("lets only staff sign in during maintenance", async () => {
    const olive = await owner();
    const priya = await outsider();
    await ok(olive.post("/api/admin/maintenance", { message: "Back at noon." }));
    const signIn = (p: Person) =>
      t.request("/api/auth/sign-in/email", json({ email: p.email, password: p.password }));
    const refused = await signIn(priya);
    expect(refused.status).toBe(503);
    expect(await data(refused)).toMatchObject({ code: "MAINTENANCE", message: "Back at noon." });
    expect((await signIn(olive)).status).toBe(200);
    await ok(olive.post("/api/admin/maintenance", { on: false }));
    expect((await signIn(priya)).status).toBe(200);
  });
});

describe("email wording", () => {
  const words = {
    subject: "Join us at {{place}}",
    heading: "Welcome",
    body: "Tap the button.",
    button: "Join",
  };

  it("uses the edited words, each organisation's own first, and can go back", async () => {
    const olive = await owner();
    const org = await school();
    await ok(olive.post("/api/admin/templates/invite", words));
    await ok(
      olive.post("/api/admin/templates/invite", {
        ...words,
        subject: "Oakfield is waiting",
        organisationId: org.id,
      }),
    );
    const invite = (email: string, orgId?: string) =>
      ok(
        orgId
          ? olive.post(`/api/admin/orgs/${orgId}/invites`, { email, role: "member" })
          : olive.post("/api/admin/invites", { email, accessLevel: "" }),
      );
    await invite("one@new.example");
    expect(t.mails.at(-1)!.subject).toBe("Join us at LifeSmart");
    await invite("two@new.example", org.id);
    expect(t.mails.at(-1)!.subject).toBe("Oakfield is waiting");
    await ok(olive.post("/api/admin/templates/invite", { reset: true }));
    await invite("three@new.example");
    expect(t.mails.at(-1)!.subject).toBe("You're invited to LifeSmart");
  });

  it("refuses a detail this email does not have", async () => {
    const olive = await owner();
    const res = await olive.post("/api/admin/templates/invite", { ...words, body: "Hi {{pet}}" });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await data(res))).toContain("pet");
  });

  it("previews in a page that can do nothing but look right", async () => {
    const olive = await owner();
    const query = new URLSearchParams({ ...words, heading: "<script>alert(1)</script>" });
    const res = await olive.get(`/admin/templates/invite/frame?${query}`);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(await res.text()).not.toContain("<script>");
  });
});

describe("addresses that bounce", () => {
  it("stops writing to one, says so in the log, and starts again when cleared", async () => {
    const olive = await owner();
    await ok(olive.post("/api/admin/suppressions", { email: "gone@new.example", note: "Left" }));
    const before = t.mails.length;
    await olive.post("/api/admin/invites", { email: "gone@new.example", accessLevel: "" });
    expect(t.mails).toHaveLength(before);
    const [row] = await t.sql.query(
      `SELECT status FROM email_log WHERE to_email = 'gone@new.example'`,
    );
    expect(row!.status).toBe("suppressed");
    await ok(olive.post("/api/admin/suppressions", { email: "gone@new.example", remove: true }));
    expect(await t.access().isSuppressed!("gone@new.example")).toBe(false);
  });
});

describe("connected apps", () => {
  const app = {
    clientId: "quiz",
    name: "Quiz",
    redirectUris: "https://quiz.example/callback",
    scopes: ["profile", "email"],
  };
  const stored = async () =>
    String(
      (await t.sql.query(`SELECT client_secret FROM oauth_client WHERE client_id = 'quiz'`))[0]!
        .client_secret,
    );

  it("shows a secret once, and keeps the old one alive for a day after replacing it", async () => {
    const olive = await owner();
    const made = await ok<{ secret: string }>(olive.post("/api/admin/clients", app));
    expect(await stored()).not.toContain(made.secret);
    expect(await verifyClientSecret(made.secret, await stored())).toBe(true);
    const next = await ok<{ secret: string }>(olive.post("/api/admin/clients/quiz/secret"));
    for (const secret of [made.secret, next.secret]) {
      expect(await verifyClientSecret(secret, await stored())).toBe(true);
    }
    const last = await ok<{ secret: string }>(
      olive.post("/api/admin/clients/quiz/secret", { now: true }),
    );
    expect(await verifyClientSecret(next.secret, await stored())).toBe(false);
    expect(await verifyClientSecret(last.secret, await stored())).toBe(true);
    const log = JSON.stringify(await t.sql.query(`SELECT detail FROM audit_log`));
    expect(log).not.toContain(last.secret);
  });

  it("refuses return addresses that are not safe", async () => {
    const olive = await owner();
    for (const bad of [
      "http://quiz.example/callback",
      "https://*.quiz.example/callback",
      "javascript:alert(1)",
      "https://quiz.example/callback#x",
    ]) {
      const res = await olive.post("/api/admin/clients", { ...app, redirectUris: bad });
      expect(res.status, bad).toBe(400);
    }
  });
});

describe("insights", () => {
  it("counts sign-ins, failures and second steps", async () => {
    const olive = await owner();
    const attempt = (password: string) =>
      t.request("/api/auth/sign-in/email", json({ email: olive.email, password }));
    expect((await attempt(olive.password)).status).toBe(200);
    expect((await attempt("wrong password")).status).toBe(401);
    const seen = await ok<{
      daily: { signIns: number; failed: number; people: number }[];
      adoption: { people: number; either: number };
    }>(olive.get("/api/admin/insights?days=7"));
    expect(seen.daily).toHaveLength(7);
    expect(seen.daily.at(-1)).toMatchObject({ people: 1, failed: 1 });
    expect(seen.adoption).toMatchObject({ people: 1, either: 0 });
    const csv = await (await olive.post("/api/admin/insights/export?days=7")).text();
    expect(csv.split("\r\n\r\n")[0]!.split("\r\n")).toHaveLength(8);
  });
});

describe("owners are told", () => {
  it("when someone becomes an owner or an admin", async () => {
    const olive = await owner();
    const sam = await t.person("sam@staff.example", { name: "Sam Staff" });
    t.mails.length = 0;
    await ok(olive.post(`/api/admin/users/${sam.id}/roles`, { accessLevel: "admin" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(t.mails.map((m) => m.to)).toContain(olive.email);
    expect(t.mails.find((m) => m.to === olive.email)!.text).toContain("Sam Staff");
  });
});

describe("what the browser may load", () => {
  it("allows no inline code or styles, and takes reports of what was blocked", async () => {
    const res = await t.request("/sign-in");
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("style-src 'self';");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("report-uri /api/csp-report");
    expect(res.headers.get("permissions-policy")).toContain("camera=()");
    for (const body of ["not json", '{"csp-report":{"blocked-uri":"https://x.example/?t=1"}}']) {
      const report = await t.request("/api/csp-report", { method: "POST", body });
      expect(report.status).toBe(204);
    }
  });

  it("shows how many people have each level, what differs, and where a permission comes from", async () => {
    const olive = await owner();
    const sam = await t.person("sam@staff.example", { roles: ["staff"] });
    await t.person("kit@staff.example", { roles: ["staff"] });
    const text = async (path: string) =>
      (await (await olive.get(path)).text()).replace(/<[^>]+>/g, "|");
    const { roles } = (await (await olive.get("/api/admin/roles")).json()) as {
      roles: { id: string; memberCount: number }[];
    };
    expect(roles.find((r) => r.id === "staff")!.memberCount).toBe(2);
    expect(roles.find((r) => r.id === "intern")!.memberCount).toBe(0);

    const compared = await text("/admin/roles?a=staff&b=intern");
    expect(compared).toContain("Only Staff");
    expect(compared).toContain("Nothing that Staff does not have.");

    await olive.post(`/api/admin/users/${sam.id}/overrides`, {
      permission: "api_keys.manage",
      effect: "grant",
    });
    await olive.post(`/api/admin/users/${sam.id}/overrides`, {
      permission: "analytics.view",
      effect: "deny",
    });
    const access = await text(`/admin/users/${sam.id}?tab=access`);
    expect(access).toContain("Staff level");
    expect(access).toContain("An exception");
    expect(access).toContain("Taken away by an exception");
  });
});

import { describe, expect, it } from "vitest";
import { readList } from "../src/invites/list";
import { json } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
const owner = () => t.person("olive@staff.example", { name: "Olive Owner", roles: ["owner"] });
const school = (name = "Oakfield Academy") =>
  t.access().orgs.create({ name, kind: "school", country: "GB" });
const data = async <T = Record<string, unknown>>(res: Response | Promise<Response>) => {
  const answer = await res;
  const body = (await answer.json()) as T;
  expect(answer.status, JSON.stringify(body)).toBeLessThan(300);
  return body;
};
const audited = async (action: string) =>
  (await t.sql.query(`SELECT target, detail FROM audit_log WHERE action = $1`, [action])).map(
    (r) => r as { target: string; detail: Record<string, unknown> },
  );
type Checked = {
  rows: { email: string; name: string | null; joining: string; problem: string | null }[];
  ready: number;
  warning: string | null;
};

describe("reading a list", () => {
  it("takes addresses on lines, with commas, or as mail programs copy them", () => {
    expect(readList("A@x.example\nb@x.example, c@x.example;d@x.example\n\n")).toHaveLength(4);
    expect(readList("Sam Reed <Sam@x.example>")[0]).toMatchObject({
      email: "sam@x.example",
      name: "Sam Reed",
    });
    expect(readList("Sam Reed, sam@x.example")).toEqual([
      { email: "sam@x.example", name: "Sam Reed", role: null, organisation: null },
    ]);
  });

  it("reads a spreadsheet by its headings, in any order", () => {
    const csv = '\uFEFFName,Role,Email\r\n"Reed, Sam",admin,sam@x.example\r\n,,not-an-address\r\n';
    expect(readList(csv)).toEqual([
      { email: "sam@x.example", name: "Reed, Sam", role: "admin", organisation: null },
      { email: "not-an-address", name: null, role: null, organisation: null },
    ]);
  });

  it("keeps something that is not an address, so it can be pointed out", () => {
    expect(readList("sam@x.example\noops").map((p) => p.email)).toEqual(["sam@x.example", "oops"]);
  });
});

describe("inviting several people", () => {
  it("points out every problem before sending anything", async () => {
    const olive = await owner();
    const org = await school();
    await t.person("staff@staff.example", { roles: ["staff"] });
    await data(olive.post("/api/admin/invites", { email: "waiting@x.example" }));
    t.mails.length = 0;
    const text = [
      "email,name,role,organisation",
      "new@x.example,New Person,,",
      "new@x.example,,,",
      "nope,,,",
      "staff@staff.example,,,",
      "waiting@x.example,,,",
      "head@x.example,,Owner,oakfield academy",
      "lost@x.example,,,Nowhere School",
      "odd@x.example,,wizard,",
      "staff@staff.example,,,Oakfield Academy",
    ].join("\n");
    const out = await data<Checked>(olive.post("/api/admin/invites/bulk", { text }));
    expect(out.rows.map((r) => r.problem)).toEqual([
      null,
      "On the list twice",
      "Not an email address",
      "Already has an account",
      "Already invited",
      null,
      "We do not know that organisation",
      '"wizard" is not a role',
      "On the list twice",
    ]);
    expect(out.rows[5]!.joining).toBe("Oakfield Academy, owner");
    expect(out.ready).toBe(2);
    expect(t.mails).toHaveLength(0);
    expect(await audited("org.invite.created")).toHaveLength(0);
    expect(org.id).toBeTruthy();
  });

  it("sends 30 in groups, each with its own log entry, message and length", async () => {
    const olive = await owner();
    const org = await school();
    t.mails.length = 0;
    const text = Array.from({ length: 30 }, (_, i) => `teacher${i}@x.example`).join("\n");
    const shared = { organisationId: org.id, role: "member", message: "See you <Monday>", days: 3 };
    const list = await data<Checked & { atOnce: number }>(
      olive.post("/api/admin/invites/bulk", { text, ...shared }),
    );
    expect(list.ready).toBe(30);
    for (let at = 0; at < 30; at += list.atOnce) {
      const rows = list.rows.slice(at, at + list.atOnce);
      const { results } = await data<{ results: { problem: string | null }[] }>(
        olive.post("/api/admin/invites/bulk", { ...shared, confirm: true, rows }),
      );
      expect(results.filter((r) => r.problem)).toEqual([]);
    }
    expect(t.mails).toHaveLength(30);
    expect(t.mails[0]!.html).toContain("See you &#60;Monday&#62;");
    expect(t.mails[0]!.text).toContain("Olive Owner says:\nSee you <Monday>");
    expect(t.mails[0]!.text).toContain("3 days");
    expect(new Set((await audited("org.invite.created")).map((r) => r.target)).size).toBe(30);
    const [row] = await t.sql.query(
      `SELECT count(*)::int AS n FROM invite WHERE organisation_id = $1 AND valid_days = 3
         AND expires_at BETWEEN now() + interval '71 hours' AND now() + interval '73 hours'`,
      [org.id],
    );
    expect(row!.n).toBe(30);
  }, 30_000);

  it("warns when the email plan would run out, and limits the length of a list", async () => {
    const olive = await owner();
    await t.sql.query(`DELETE FROM email_log`);
    await t.sql.query(
      `INSERT INTO email_log (id, to_email, subject, template, status, sent_at)
       SELECT 'e' || n, 'x@x.example', 's', 'other', 'sent', now() FROM generate_series(1, 99) n`,
    );
    const text = "a@x.example, b@x.example";
    const out = await data<Checked>(olive.post("/api/admin/invites/bulk", { text }));
    expect(out.warning).toContain("100 a day and 99 have gone");
    const many = Array.from({ length: 101 }, (_, i) => `p${i}@x.example`).join("\n");
    expect((await olive.post("/api/admin/invites/bulk", { text: many })).status).toBe(400);
    const rows = Array.from({ length: 11 }, (_, i) => ({ email: `p${i}@x.example` }));
    const res = await olive.post("/api/admin/invites/bulk", { confirm: true, rows });
    expect(res.status).toBe(400);
  });

  it("cannot be used to give access the sender could not give one at a time", async () => {
    await owner();
    const ada = await t.person("ada@staff.example", { roles: ["admin"] });
    const text = "email,role\nnew@x.example,owner";
    const out = await data<Checked>(ada.post("/api/admin/invites/bulk", { text }));
    expect(out.ready).toBe(0);
    // Skipping the check does not help.
    const rows = [{ email: "new@x.example", role: "owner" }];
    const sent = await data<{ results: { problem: string | null }[] }>(
      ada.post("/api/admin/invites/bulk", { confirm: true, rows }),
    );
    expect(sent.results[0]!.problem).toBeTruthy();
    expect(t.mails.filter((m) => m.to === "new@x.example")).toHaveLength(0);
    const vik = await t.person("vik@staff.example", { roles: ["viewer"] });
    expect((await vik.post("/api/admin/invites/bulk", { text })).status).toBe(403);
  });
});

describe("the list of invitations", () => {
  it("counts each status, filters by it, and acts on all of one kind", async () => {
    const olive = await owner();
    const org = await school();
    const other = await school("Hillside School");
    for (const [email, to] of [
      ["one@x.example", org.id],
      ["two@x.example", org.id],
      ["three@x.example", org.id],
      ["else@x.example", other.id],
    ])
      await data(olive.post("/api/admin/invites", { email, organisationId: to, days: 5 }));
    await t.sql.query(
      `UPDATE invite SET expires_at = now() - interval '1 day' WHERE email IN ('one@x.example', 'else@x.example')`,
    );
    type List = { invites: { email: string }[]; counts: Record<string, number> };
    const list = (query = "") => data<List>(olive.get(`/api/admin/invites${query}`));
    expect((await list()).counts).toEqual({ pending: 2, accepted: 0, expired: 2, revoked: 0 });
    expect((await list("?status=expired")).invites).toHaveLength(2);
    expect((await list(`?organisation=${org.id}`)).counts).toMatchObject({
      pending: 2,
      expired: 1,
    });
    expect((await list("?organisation=staff")).invites).toHaveLength(0);

    t.mails.length = 0;
    const again = await data(
      olive.post("/api/admin/invites/resend-all", { organisationId: org.id }),
    );
    expect(again).toMatchObject({ done: 1, left: 0 });
    expect(t.mails.map((m) => m.to)).toEqual(["one@x.example"]);
    // It keeps the length it was first given.
    expect(t.mails[0]!.text).toContain("5 days");

    expect((await olive.post("/api/admin/invites/revoke-all", {})).status).toBe(400);
    await data(olive.post("/api/admin/invites/revoke-all", { organisationId: org.id }));
    expect((await list()).counts).toEqual({ pending: 0, accepted: 0, expired: 1, revoked: 3 });
    expect(await audited("invite.revoked")).toHaveLength(3);
  });
});

describe("templates", () => {
  it("fill the form, replace one with the same name, and go", async () => {
    const olive = await owner();
    const org = await school();
    const save = (b: object) => data<{ id: string }>(olive.post("/api/admin/invites/templates", b));
    const { id } = await save({
      name: "New teacher",
      organisationId: org.id,
      role: "admin",
      message: "Welcome to Oakfield",
      days: 14,
    });
    const again = await save({ name: "new TEACHER", organisationId: org.id, message: "Hello" });
    expect(again.id).toBe(id);
    const page = await (await olive.get(`/admin/invites?template=${id}`)).text();
    expect(page).toContain("Hello</textarea>");
    expect(page).toMatch(new RegExp(`value="${org.id}" selected`));
    await data(olive.post(`/api/admin/invites/templates/${id}/remove`));
    expect((await olive.post(`/api/admin/invites/templates/${id}/remove`)).status).toBe(404);
    expect((await olive.post("/api/admin/invites/templates", { name: "" })).status).toBe(400);
  });
});

describe("shared links", () => {
  async function made(maxUses = 2) {
    const olive = await owner();
    const org = await school();
    const link = await data<{ id: string; url: string; qr: string }>(
      olive.post("/api/admin/invites/links", {
        label: "Staff day",
        organisationId: org.id,
        maxUses,
        days: 1,
      }),
    );
    const token = new URL(link.url).searchParams.get("token")!;
    const ask = (email: string, name = "") =>
      t.request("/api/invite-link", json({ token, email, name }));
    const used = async () =>
      Number((await t.sql.query(`SELECT uses FROM invite_link WHERE id = $1`, [link.id]))[0]!.uses);
    t.mails.length = 0;
    return { olive, org, link, token, ask, used };
  }

  it("sends each person their own invitation, which joins them as a member", async () => {
    const { org, link, ask, used, token } = await made();
    expect(link.qr).toContain("<svg");
    const stored = await t.sql.query(`SELECT * FROM invite_link`);
    expect(JSON.stringify(stored)).not.toContain(token);
    const page = await t.request(new URL(link.url).pathname + new URL(link.url).search);
    expect(await page.text()).toContain("Join Oakfield Academy");
    await data(ask("new@x.example", "New Person"));
    expect(t.mails[0]!.to).toBe("new@x.example");
    const [invite] = await t.sql.query(`SELECT * FROM invite`);
    expect(invite).toMatchObject({
      organisation_id: org.id,
      org_role: "member",
      name: "New Person",
    });
    // Asking twice sends it again and uses one place.
    await data(ask("new@x.example"));
    expect(t.mails).toHaveLength(2);
    expect(await used()).toBe(1);
    expect(await audited("invite.link.used")).toHaveLength(1);
  });

  it("stops when it is full, even when two people ask at once", async () => {
    const { ask, used } = await made(1);
    const answers = await Promise.all([ask("a@x.example"), ask("b@x.example")]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await used()).toBe(1);
  });

  it("says the same to a member as to a stranger, and takes no place", async () => {
    const { ask, used, org } = await made();
    const mo = await t.person("mo@x.example");
    await t.access().orgs.setPrincipal(mo.id, "external");
    await t.access().orgs.addMember(org.id, mo.id, "member", mo.id);
    t.mails.length = 0;
    expect(await data(ask("mo@x.example"))).toEqual({ ok: true });
    expect(await data(ask("olive@staff.example"))).toEqual({ ok: true });
    expect(await used()).toBe(0);
    expect(t.mails).toHaveLength(0);
  });

  it("cannot replace an invitation to somewhere else", async () => {
    const { olive, ask } = await made();
    await data(olive.post("/api/admin/invites", { email: "vip@x.example", accessLevel: "admin" }));
    await data(ask("vip@x.example"));
    const rows = await t.sql.query(`SELECT organisation_id, revoked_at FROM invite`);
    expect(rows).toEqual([{ organisation_id: null, revoked_at: null }]);
  });

  it("stops when it is turned off, runs out, or its maker leaves", async () => {
    const { olive, link, ask } = await made();
    await t.sql.query(`UPDATE "user" SET banned = true WHERE id = $1`, [olive.id]);
    expect((await ask("a@x.example")).status).toBe(404);
    await t.sql.query(`UPDATE "user" SET banned = false WHERE id = $1`, [olive.id]);
    await t.sql.query(`UPDATE invite_link SET expires_at = now() - interval '1 minute'`);
    expect((await ask("a@x.example")).status).toBe(404);
    await t.sql.query(`UPDATE invite_link SET expires_at = now() + interval '1 hour'`);
    await data(olive.post(`/api/admin/invites/links/${link.id}/revoke`));
    expect((await ask("a@x.example")).status).toBe(404);
    const path = new URL(link.url).pathname + new URL(link.url).search;
    expect((await t.request(path)).status).toBe(410);
  });
});

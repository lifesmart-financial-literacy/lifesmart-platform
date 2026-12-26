import { describe, expect, it } from "vitest";
import { neonAccessStore } from "../src/access";
import { checkChain } from "../src/governance/audit-chain";
import { AGREED_HEADER } from "../src/governance/policies";
import { runDueJobs } from "../src/jobs";
import { cookieFrom, json } from "./helpers";
import { usePgApp } from "./pg";
// @ts-expect-error plain .mjs script without types
import { purgeAudit } from "../scripts/purge-audit.mjs";

const t = usePgApp();
const jobs = async (env = t.env) =>
  Object.fromEntries(
    (
      await runDueJobs(
        { env, sql: t.sql, access: neonAccessStore(env), fetch: t.fetch, auth: t.auth() },
        { force: true },
      )
    ).map((r) => [r.name, r.outcome]),
  );
const body = async <T = Record<string, never>>(res: Response) => (await res.json()) as T;
const publish = (policy: string, version: string, more: Record<string, unknown> = {}) =>
  t.sql.query(
    `INSERT INTO policy_version (id, policy, version, summary, ask_again, published_at)
     VALUES ($1 || $2, $1, $2, $3, $4, $5)`,
    [
      policy,
      version,
      more.summary ?? null,
      more.askAgain ?? false,
      more.at ?? new Date(Date.now() - 86_400_000).toISOString(),
    ],
  );
const now = () => new Date().toISOString();

describe("policies", () => {
  it("records what was agreed at sign-up and never asks again", async () => {
    await publish("privacy", "1");
    await publish("terms", "1");
    const init = json({
      email: "sam@example.com",
      password: "correct horse battery staple",
      name: "Sam",
    });
    const res = await t.request("/api/auth/sign-up/email", {
      ...init,
      headers: { ...(init.headers as Record<string, string>), [AGREED_HEADER]: "1" },
    });
    expect(res.status).toBe(200);
    const rows = await t.sql.query(
      `SELECT policy_version_id, via, accepted_by FROM policy_acceptance ORDER BY 1`,
    );
    expect(rows).toEqual([
      { policy_version_id: "privacy1", via: "sign-up", accepted_by: "sam@example.com" },
      { policy_version_id: "terms1", via: "sign-up", accepted_by: "sam@example.com" },
    ]);
    const home = await t.request("/security", { headers: { cookie: cookieFrom(res) } });
    expect(home.status).toBe(200);
  });

  it("asks someone who never saw the box, once, and brings them back", async () => {
    await publish("privacy", "1");
    const sam = await t.person("sam@example.com");
    const sent = await sam.get("/security");
    expect(sent.headers.get("location")).toBe("/agree?next=%2Fsecurity");
    expect(await (await sam.get("/agree?next=/security")).text()).toContain("Privacy policy");
    const done = await sam.post("/api/me/agree", { next: "/security" });
    expect(await body(done)).toMatchObject({ next: "/security" });
    expect((await sam.get("/security")).status).toBe(200);
    const away = await sam.post("/api/me/agree", { next: "//evil.example" });
    expect(await body(away)).toMatchObject({ next: "/" });
  });

  it("leaves people from before the first version alone until a version asks again", async () => {
    const sam = await t.person("sam@example.com");
    await publish("terms", "1", { at: now() });
    expect((await sam.get("/security")).status).toBe(200);
    await publish("terms", "2", { at: now() });
    expect((await sam.get("/security")).status).toBe(200);
    await publish("terms", "3", { at: now(), askAgain: true, summary: "Refunds changed." });
    expect((await sam.get("/")).headers.get("location")).toContain("/agree");
    expect(await (await sam.get("/agree")).text()).toContain("Refunds changed.");
    await sam.post("/api/me/agree");
    await publish("terms", "4", { at: now() });
    expect((await sam.get("/security")).status).toBe(200);
  });

  it("lets staff publish a version and export who agreed", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const bad = await boss.post("/api/admin/policies", {
      policy: "terms",
      version: "2",
      askAgain: true,
    });
    expect(await body(bad)).toMatchObject({ field: "summary" });
    const good = { policy: "terms", version: "2", askAgain: true, summary: "New address." };
    expect((await boss.post("/api/admin/policies", good)).status).toBe(200);
    expect(await body(await boss.post("/api/admin/policies", good))).toMatchObject({
      field: "version",
    });
    await boss.post("/api/me/agree");
    const csv = await (await boss.post("/api/admin/policies/export")).text();
    expect(csv).toContain("Terms of use,2,boss@example.com");
    const page = await boss.get("/admin/policies");
    expect(await page.text()).toContain("Terms of use, version 2");
  });

  it("records an organisation's agreement from an owner only", async () => {
    await publish("dpa", "1");
    const org = await t.access().orgs.create({ name: "Oakfield", kind: "school", country: "GB" });
    const people = [];
    for (const role of ["owner", "admin"] as const) {
      const p = await t.person(`${role}@oakfield.example`);
      await t.sql.query(`DELETE FROM organisation_member WHERE user_id = $1`, [p.id]);
      await t.sql.query(`DELETE FROM user_org_context WHERE user_id = $1`, [p.id]);
      await t.access().orgs.setPrincipal(p.id, "external");
      await t.access().orgs.addMember(org.id, p.id, role, null);
      people.push(p);
    }
    const [owner, admin] = people as [(typeof people)[0], (typeof people)[0]];
    expect(await (await owner.get(`/org/${org.slug}`)).text()).toContain(
      "Agree to our data processing agreement.",
    );
    expect((await admin.post(`/api/orgs/${org.id}/agreement`)).status).toBeGreaterThanOrEqual(400);
    expect((await owner.post(`/api/orgs/${org.id}/agreement`)).status).toBe(200);
    expect(await (await admin.get(`/org/${org.slug}/settings`)).text()).toContain(
      "owner@oakfield.example agreed to version 1",
    );
    // Agreeing for an organisation is not agreeing to anything yourself.
    const [row] = await t.sql.query(`SELECT organisation_id FROM policy_acceptance`);
    expect(row).toEqual({ organisation_id: org.id });
  });
});

describe("audit log", () => {
  const add = (n: number, daysAgo = 0) =>
    t.sql.query(
      `INSERT INTO audit_log (id, actor_email, action, target, detail, created_at)
       SELECT gen_random_uuid()::text, 'a@example.com', 'test.row', i::text, '{"b":1,"a":[2]}',
         now() - make_interval(days => $2::int) FROM generate_series(1, $1::int) i`,
      [n, daysAgo],
    );
  const breaks = () => t.sql.query(`SELECT * FROM audit_log_breaks()`);
  /** What someone with the database password could do. */
  const tamper = async (sql: string) => {
    await t.sql.query(`ALTER TABLE audit_log DISABLE TRIGGER audit_log_fixed`);
    await t.sql.query(sql);
    await t.sql.query(`ALTER TABLE audit_log ENABLE TRIGGER audit_log_fixed`);
  };

  it("numbers and links every row, and refuses changes", async () => {
    await add(5);
    expect(await breaks()).toEqual([]);
    await expect(t.sql.query(`UPDATE audit_log SET target = 'x'`)).rejects.toThrow(/cannot be/);
    await expect(t.sql.query(`DELETE FROM audit_log`)).rejects.toThrow(/cannot be/);
  });

  it.each([
    ["changed", `UPDATE audit_log SET target = 'x' WHERE seq = 3`, 3],
    ["missing", `DELETE FROM audit_log WHERE seq = 3`, 4],
    ["missing", `DELETE FROM audit_log WHERE seq = 5`, 5],
  ])("finds a row that was %s", async (problem, sql, seq) => {
    await add(5);
    await tamper(sql);
    const [found] = await breaks();
    expect({ ...found, seq: Number(found?.seq) }).toEqual({ seq, problem });
  });

  it("spots a rebuilt log, tells owners once, and shows it on the system page", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    await add(5);
    expect((await jobs())["audit-check"]).toBe("ok");
    // Rewrites a row and recomputes every hash after it, so the chain itself is fine.
    await tamper(`DO $$ DECLARE r audit_log; h text := ''; BEGIN
      UPDATE audit_log SET target = 'x' WHERE seq = 2;
      FOR r IN SELECT * FROM audit_log ORDER BY seq LOOP
        h := audit_row_hash(h, r); UPDATE audit_log SET hash = h WHERE seq = r.seq;
      END LOOP;
      UPDATE audit_chain SET head_hash = h; END $$`);
    expect(await breaks()).toEqual([]);
    t.mails.length = 0;
    await jobs();
    await jobs();
    const told = t.mails.filter((m) => m.subject.includes("audit log has been changed"));
    expect(told.map((m) => m.to)).toEqual(["boss@example.com"]);
    expect(await (await boss.get("/admin/system")).text()).toContain("The log was rebuilt");
  });

  it("does not mistake a new signing secret for tampering", async () => {
    await add(3);
    await jobs();
    await jobs({ ...t.env, BETTER_AUTH_SECRET: "another-secret-another-secret-another" });
    const state = await checkChain(
      { ...t.env, BETTER_AUTH_SECRET: "a-third-secret-a-third-secret-a-third" },
      t.sql,
    );
    expect(state).toMatchObject({ ok: true });
    expect(state.unreadable).toBeGreaterThan(0);
  });

  it("still holds after retention takes the oldest rows", async () => {
    await add(4, 4000);
    await add(3);
    expect(await t.access().purgeExpiredLogs()).toMatchObject({ audit: 4 });
    await add(2, 1);
    expect(await breaks()).toEqual([]);
    await t.access().purgeExpiredLogs();
    expect(await breaks()).toEqual([]);
  });

  it("the monthly cleanup removes rows older than 30 days in one database call", async () => {
    await add(4, 40);
    await add(3);
    let calls = 0;
    const client = {
      query: (text: string, params?: unknown[]) => {
        calls += 1;
        return t.sql.query(text, params);
      },
    };
    const [result] = await purgeAudit(client);
    expect(calls).toBe(1);
    expect(Number(result.removed)).toBe(4);
    const left = await t.sql.query(`SELECT seq FROM audit_log ORDER BY seq`);
    expect(left.map((r) => Number(r.seq))).toEqual([5, 6, 7]);
    expect(await breaks()).toEqual([]);
    const [settings] = await t.sql.query(
      `SELECT last_purged_at FROM log_settings WHERE id = 'default'`,
    );
    expect(settings?.last_purged_at).toBeTruthy();
  });

  it("copies rows out in order, signed, and keeps them until they arrive", async () => {
    const env = { ...t.env, AUDIT_STREAM_URL: "https://siem.example/in", AUDIT_STREAM_SECRET: "s" };
    await add(4, 4000);
    let up = false;
    const got: { text: string; signature: string | null }[] = [];
    t.onFetch((url, init) => {
      if (url !== env.AUDIT_STREAM_URL) return null;
      if (!up) return new Response("", { status: 503 });
      got.push({
        text: String(init?.body),
        signature: new Headers(init?.headers).get("x-lifesmart-signature"),
      });
      return new Response("");
    });
    expect((await jobs(env))["audit-copy"]).toBe("failed");
    expect(await neonAccessStore(env).purgeExpiredLogs()).toMatchObject({ audit: 0 });
    up = true;
    expect((await jobs(env))["audit-copy"]).toBe("ok");
    const seqs = got[0]!.text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).seq);
    expect(seqs).toEqual([1, 2, 3, 4]);
    expect(got[0]!.signature).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    got.length = 0;
    await add(1);
    await jobs(env);
    expect(JSON.parse(got[0]!.text)).toMatchObject({ seq: 5, action: "test.row" });
    // Once they had arrived, retention took the four old ones.
    const left = await t.sql.query(`SELECT seq FROM audit_log`);
    expect(left.map((r) => Number(r.seq))).toEqual([5]);
  });

  it("archives to storage without replacing anything", async () => {
    const files = new Map<string, string>();
    const AUDIT_ARCHIVE = {
      put: async (name: string, value: string, opts: { onlyIf: Headers }) => {
        expect(opts.onlyIf.get("if-none-match")).toBe("*");
        files.set(name, value);
      },
    } as unknown as R2Bucket;
    await add(3);
    await jobs({ ...t.env, AUDIT_ARCHIVE });
    expect([...files.keys()]).toEqual(["audit/000000000001-000000000003.ndjson"]);
  });
});

describe("access reviews", () => {
  it("opens every quarter, needs a second person, and closes when everyone is checked", async () => {
    const ann = await t.person("ann@example.com", { roles: ["owner"] });
    const bob = await t.person("bob@example.com", { roles: ["owner"] });
    const cat = await t.person("cat@example.com", { roles: ["admin"] });
    await t.person("dan@example.com", { roles: ["staff"] });
    t.mails.length = 0;
    await jobs();
    await jobs();
    expect(t.mails.filter((m) => m.subject.startsWith("Check who has")).length).toBe(2);
    const [review] = await t.sql.query(`SELECT id FROM access_review`);
    const keep = (by: typeof ann, userId: string) =>
      by.post(`/api/admin/reviews/${review!.id}/keep`, { userId });
    expect((await keep(ann, ann.id)).status).toBe(409);
    expect((await keep(bob, ann.id)).status).toBe(200);
    expect((await keep(ann, bob.id)).status).toBe(200);
    expect(await (await ann.get("/admin/reviews")).text()).toContain("1 still to check");
    // Taking the access away is an answer too.
    await t.access().setUserRoleIds(cat.id, ["staff"]);
    expect(await (await ann.get("/admin/reviews")).text()).toContain("3 checked, 1 changed");
    const csv = await (await ann.post(`/api/admin/reviews/${review!.id}/export`)).text();
    expect(csv).toContain("cat@example.com,admin,changed");
    await jobs();
    expect((await t.sql.query(`SELECT id FROM access_review`)).length).toBe(1);
  });
});

describe("emergency accounts", () => {
  it("needs a security key, and every sign-in is announced", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const spare = await t.person("spare@example.com", { roles: ["owner"] });
    const add = () => boss.post("/api/admin/emergency", { userId: spare.id, keptAt: "Safe" });
    expect(await body(await add())).toMatchObject({ field: "userId" });
    await t.sql.query(
      `INSERT INTO passkey (id, name, public_key, user_id, credential_id, counter, device_type, backed_up, created_at)
       VALUES ('p1', 'Key', 'k', $1, 'c1', 0, 'singleDevice', false, now())`,
      [spare.id],
    );
    expect((await add()).status).toBe(200);
    t.mails.length = 0;
    const signIn = (who: typeof boss) =>
      t.request("/api/auth/sign-in/email", json({ email: who.email, password: who.password }));
    await signIn(boss);
    await signIn(spare);
    await expect
      .poll(() => t.mails.filter((m) => m.subject.includes("emergency")).map((m) => m.to))
      .toEqual(["boss@example.com", "spare@example.com"]);
    const [row] = await t.sql.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'emergency.used'`,
    );
    expect(row!.n).toBe(1);
    expect(await (await boss.get("/admin/reviews")).text()).toContain("spare@example.com");
  });
});

describe("undo", () => {
  it("brings back an invitation and a proven domain, but not for long", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const org = await t.access().orgs.create({ name: "Oakfield", kind: "school", country: "GB" });
    const at = `/api/admin/orgs/${org.id}`;
    await boss.post(`${at}/domains`, { domain: "oakfield.example" });
    await t.access().orgs.verifyDomain(org.id, "oakfield.example", "dns");
    const gone = await boss.post(`${at}/domains/oakfield.example/remove`);
    const { undo } = await body<{ undo: { path: string; body: unknown } }>(gone);
    expect((await boss.post(undo.path, undo.body)).status).toBe(200);
    const [domain] = await t.sql.query(`SELECT verified_by FROM organisation_domain`);
    expect(domain).toEqual({ verified_by: "dns" });

    await boss.post(`${at}/invites`, { email: "new@oakfield.example", role: "member" });
    const [invite] = await t.sql.query(`SELECT id FROM invite`);
    const cancel = () => boss.post(`/api/admin/invites/${invite!.id}/revoke`);
    const back = await body<{ undo: { path: string } }>(await cancel());
    expect((await boss.post(back.undo.path)).status).toBe(200);
    await cancel();
    await t.sql.query(`UPDATE invite SET revoked_at = now() - interval '1 hour'`);
    expect((await boss.post(back.undo.path)).status).toBe(404);
  });
});

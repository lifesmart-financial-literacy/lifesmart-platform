import { describe, expect, it } from "vitest";
import { DATA, KEEP, SUBPROCESSORS, TABLES } from "../src/governance/data-map";
import { finishDeletions } from "../src/governance/deletion";
import { purgeExpiredData } from "../src/retention";
import { makeExternal } from "../src/orgs/core";
import { sqlOrgStore } from "../src/orgs/sql";
import { usePgApp } from "./pg";

const t = usePgApp();
const run = (text: string, params: unknown[] = []) => t.sql.query(text, params);
const count = async (table: string) =>
  Number((await run(`SELECT count(*)::int AS n FROM "${table}"`))[0]!.n);

/** Something in every table that knows people by address or by a loose id, all `age` days old. */
async function traces(id: string, email: string, age = 0) {
  const at = `now() - make_interval(days => ${age})`;
  await run(
    `INSERT INTO organisation (id, slug, name, kind, status)
     VALUES ('o', 'oakfield', 'Oakfield', 'school', 'active') ON CONFLICT DO NOTHING`,
  );
  await run(
    `INSERT INTO invite (id, email, name, token_hash, principal, created_at, sent_at, expires_at)
     VALUES (gen_random_uuid(), $1, 'Ada', gen_random_uuid(), 'external', ${at}, ${at}, ${at})`,
    [email],
  );
  await run(
    `INSERT INTO support_request (id, email, topic, message, context, status, closed_at)
     VALUES (gen_random_uuid(), $1, 'other', 'Help', '{}', 'closed', ${at})`,
    [email],
  );
  await run(
    `INSERT INTO email_log (id, to_email, subject, template, status)
     VALUES (gen_random_uuid(), $1, 'Hello', 'welcome', 'sent')`,
    [email.toUpperCase()],
  );
  await run(
    `INSERT INTO sign_in_attempt (id, email, ok, method, ip_hash, at)
     VALUES (gen_random_uuid(), $1, false, 'password', 'x', ${at})`,
    [email],
  );
  await run(
    `INSERT INTO staff_note (id, entity, entity_id, author_email, body)
     VALUES (gen_random_uuid(), 'user', $1, 'lee@lifesmart.example', 'Rang')`,
    [id],
  );
  await run(`INSERT INTO entity_tag (entity, entity_id, tag) VALUES ('user', $1, 'vip')`, [id]);
  await run(`INSERT INTO sent_alert (key, at) VALUES ('welcome:' || $1, ${at})`, [id]);
  await run(
    `INSERT INTO verification (id, identifier, value, expires_at)
     VALUES (gen_random_uuid(), 'reset:x', $1, now() + interval '1 hour')`,
    [id],
  );
  await run(
    `INSERT INTO access_review (id, opened_at, due_at, closed_at) VALUES ('r', ${at}, ${at}, ${at})`,
  );
  await run(
    `INSERT INTO access_review_item (review_id, user_id, name, email, level)
     VALUES ('r', $1, 'Ada', $2, 'admin')`,
    [id, email],
  );
  await run(
    `INSERT INTO organisation_request (id, organisation_id, kind, tool_id, status, created_by, decided_at)
     VALUES (gen_random_uuid(), 'o', 'tool', 'live', 'done', $1, ${at})`,
    [email],
  );
}

/** The hourly job, once the wait is over. */
async function weekLater() {
  await run(`UPDATE account_deletion SET delete_after = now() - interval '1 minute'`);
  const ctx = { env: t.env, sql: t.sql, access: t.access(), fetch: t.fetch, auth: t.auth() };
  return finishDeletions(ctx);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as any;

/** Every table that still has the id or the address somewhere in a row. */
async function mentions(id: string, email: string) {
  const found: string[] = [];
  for (const table of TABLES.keys()) {
    const [row] = await run(
      `SELECT count(*)::int AS n FROM "${table}" x
       WHERE strpos(x::text, $1) > 0 OR strpos(lower(x::text), lower($2)) > 0`,
      [id, email],
    );
    if (Number(row!.n)) found.push(table);
  }
  return found;
}

describe("the data map", () => {
  it("covers every table, and no others", async () => {
    const real = await run(
      `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
    );
    expect([...TABLES.keys()].sort()).toEqual(real.map((r) => String(r.name)).sort());
  });

  it("is right about what the database deletes with an account", async () => {
    const rows = await run(
      `SELECT c.conrelid::regclass::text AS name, c.confrelid::regclass::text AS parent
       FROM pg_constraint c WHERE c.contype = 'f' AND c.confdeltype = 'c'`,
    );
    // A row also goes when the row it belongs to does: a group place with its membership.
    const gone = new Set(['"user"', "user"]);
    for (let before = 0; before !== gone.size;) {
      before = gone.size;
      for (const r of rows) {
        const shared = ["organisation", "organisation_directory", "access_review"];
        if (gone.has(String(r.parent)) && !shared.includes(String(r.name)))
          gone.add(String(r.name));
      }
    }
    const wrong = [...TABLES].filter(
      ([name, held]) => held.erase === "with account" && !gone.has(name),
    );
    expect(wrong.map(([name]) => name)).toEqual([]);
  });

  it("says where each thing is in the file, or why it is not there", async () => {
    const ada = await t.person("ada@home.example");
    const { file } = await read(await ada.post("/api/me/export"));
    for (const [name, held] of TABLES) {
      if (held.erase === "none") continue;
      if (held.file) expect(Object.keys(file), name).toContain(held.file);
      else expect(held.why, `${name} needs a reason`).toBeTruthy();
      if (held.erase === "kept") expect(held.why, `${name} needs a reason`).toBeTruthy();
    }
  });

  it("matches the published schedule", async () => {
    const lines = DATA.flatMap(({ area, purpose, tables }) => [
      `## ${area}`,
      "",
      purpose,
      "",
      "| Table | Holds | Kept | When the account is deleted | In the download |",
      "| --- | --- | --- | --- | --- |",
      ...Object.entries(tables).map(([name, held]) => {
        const erased = held.erase === "none" ? "Nothing personal" : held.erase;
        const after = held.erase === "kept" ? `Kept. ${held.why}` : erased;
        const file = held.file
          ? `\`${held.file}\``
          : held.erase === "none"
            ? ""
            : `No. ${held.why}`;
        const cells = [`\`${name}\``, held.holds, held.keep, after, file];
        return `| ${cells.map((cell) => cell.replace(/^./, (l) => l.toUpperCase())).join(" | ")} |`;
      }),
      "",
    ]);
    const { format } = await import("prettier");
    const text = await format(
      [
        "# What is kept, and for how long",
        "",
        "Made from `apps/accounts/src/governance/data-map.ts`. Do not edit it by hand. After a change, run",
        "`npx vitest run test/data-protection.pg.test.ts -u` in `apps/accounts`.",
        "",
        "The nightly jobs `data-retention`, `log-retention` and `closed-accounts` do the deleting.",
        "",
        ...lines,
        "## Who else handles it",
        "",
        "| Company | What it does | What it sees | Where |",
        "| --- | --- | --- | --- |",
        ...SUBPROCESSORS.map((s) => `| ${s.name} | ${s.does} | ${s.data} | ${s.where} |`),
      ].join("\n"),
      { parser: "markdown", printWidth: 100 },
    );
    await expect(text).toMatchFileSnapshot("../../../docs/data-protection/retention.md");
  });
});

describe("deleting an account", () => {
  const kept = [...TABLES].filter(([, held]) => held.erase === "kept").map(([name]) => name);
  const others = (names: string[]) => names.filter((name) => !kept.includes(name));

  it("leaves nothing behind but what the map says is kept", async () => {
    const ada = await t.person("ada@home.example");
    await traces(ada.id, ada.email);
    expect(others(await mentions(ada.id, ada.email)).length).toBeGreaterThan(10);
    expect((await ada.post("/api/me/delete", { confirm: "DELETE" })).status).toBe(200);
    expect(await weekLater()).toEqual({ deleted: 1, held: 0 });
    expect(others(await mentions(ada.id, ada.email))).toEqual([]);
    expect(await count("access_review_item")).toBe(1);
    const [entry] = await run(`SELECT * FROM audit_log WHERE action = 'account.deleted'`);
    expect(entry).toMatchObject({ target: ada.id, actor_email: null });
  });

  it("does not leave an organisation without an owner", async () => {
    const ada = await t.person("ada@home.example");
    const sam = await t.person("sam@home.example");
    await run(
      `INSERT INTO organisation (id, slug, name, kind, status) VALUES ('o', 'oakfield', 'Oakfield', 'school', 'active')`,
    );
    for (const [person, role] of [
      [ada, "owner"],
      [sam, "member"],
    ] as const) {
      await makeExternal(
        sqlOrgStore((text, params) => t.sql.query(text, params)),
        person.id,
      );
      await run(
        `INSERT INTO organisation_member (organisation_id, user_id, role) VALUES ('o', $1, $2)`,
        [person.id, role],
      );
    }
    const refused = await ada.post("/api/me/delete", { confirm: "DELETE" });
    expect(refused.status).toBe(409);
    expect((await read(refused)).message).toContain("only owner of Oakfield");
    await run(`UPDATE organisation_member SET role = 'owner'`);
    expect((await ada.post("/api/me/delete", { confirm: "DELETE" })).status).toBe(200);
    // Sam left the job in between, so it waits rather than strand the organisation.
    await run(`UPDATE organisation_member SET role = 'member' WHERE user_id = $1`, [sam.id]);
    expect(await weekLater()).toEqual({ deleted: 0, held: 1 });
    expect((await run(`SELECT held FROM account_deletion`))[0]!.held).toContain("only owner");
    await run(`UPDATE organisation_member SET role = 'owner'`);
    expect(await weekLater()).toEqual({ deleted: 1, held: 0 });
  });

  it("can be done by an admin for somebody else, once the account is closed", async () => {
    const owner = await t.person("owner@lifesmart.example", { roles: ["owner"] });
    const lead = await t.person("lead@lifesmart.example", { roles: ["leadership"] });
    const ada = await t.person("ada@home.example");
    await traces(ada.id, ada.email);
    const path = `/api/admin/users/${ada.id}`;
    const ask = { reason: "They emailed us on 3 May", confirm: "ADA@home.example" };
    expect((await owner.post(`${path}/erase`, ask)).status).toBe(409);
    expect((await owner.post(`${path}/disable`, {})).status).toBe(200);
    expect((await lead.post(`${path}/erase`, ask)).status).toBe(403);
    expect((await owner.post(`${path}/erase`, { ...ask, confirm: "ada" })).status).toBe(400);
    expect((await owner.post(`${path}/erase`, { ...ask, reason: "" })).status).toBe(400);
    expect(await mentions(ada.id, ada.email)).toContain("user");
    expect((await owner.post(`${path}/erase`, ask)).status).toBe(200);
    expect(others(await mentions(ada.id, ada.email))).toEqual([]);
  });

  it("happens by itself to people who left, only when a time is set", async () => {
    const owner = await t.person("owner@lifesmart.example", { roles: ["owner"] });
    const ada = await t.person("ada@home.example");
    const sam = await t.person("sam@home.example");
    for (const person of [ada, sam]) {
      await owner.post(`/api/admin/users/${person.id}/offboard`, { reason: "Left" });
    }
    await run(
      `UPDATE user_lifecycle SET offboarded_at = now() - interval '91 days' WHERE user_id = $1`,
      [ada.id],
    );
    const { runDueJobs } = await import("../src/jobs");
    const ctx = {
      env: t.env,
      sql: t.sql,
      access: t.access(),
      fetch: t.fetch,
      auth: t.auth(),
    };
    await runDueJobs(ctx, { force: true });
    expect(await count("user")).toBe(3);
    const saved = await owner.post("/api/admin/system/retention", { closedAccountDays: 90 });
    expect(saved.status).toBe(200);
    await runDueJobs(ctx, { force: true });
    const left = await run(`SELECT email FROM "user" ORDER BY email`);
    expect(left.map((r) => r.email)).toEqual([owner.email, sam.email]);
  });
});

describe("a copy of somebody's data", () => {
  it("can be made by an admin, with what staff wrote kept apart", async () => {
    const owner = await t.person("owner@lifesmart.example", { roles: ["owner"] });
    const lead = await t.person("lead@lifesmart.example", { roles: ["leadership"] });
    const ada = await t.person("ada@home.example");
    await traces(ada.id, ada.email);
    expect((await lead.post(`/api/admin/users/${ada.id}/data`)).status).toBe(403);
    const { file } = await read(await owner.post(`/api/admin/users/${ada.id}/data`));
    expect(file.account.email).toBe(ada.email);
    expect(file.supportRequests).toHaveLength(1);
    expect(file.invitations).toHaveLength(1);
    expect(file.organisationRequests).toHaveLength(1);
    expect(file.checkBeforeSending.notes[0].body).toBe("Rang");
    const own = await (await ada.post("/api/me/export")).text();
    expect(own).not.toContain("Rang");
  });
});

it("the page for people gives the periods in use, not the usual ones", async () => {
  const ada = await t.person("ada@home.example");
  await run(`UPDATE log_settings SET email_retention_days = 77, session_retention_days = 12`);
  const page = await (await ada.get("/privacy/data")).text();
  expect(page).toContain("77 days");
  expect(page).toContain("12 days after it ends");
  expect(page).not.toContain("Set in Admin");
});

describe("the nightly clean-up", () => {
  const TIMED = {
    invite: KEEP.invites,
    support_request: KEEP.support,
    access_review: KEEP.accessReviews,
    access_review_item: KEEP.accessReviews,
    organisation_request: KEEP.requests,
    sent_alert: KEEP.alerts,
    sign_in_attempt: KEEP.signInAttempts,
  };

  it.each(Object.entries(TIMED))("deletes %s after %d days, not before", async (table, days) => {
    const ada = await t.person("ada@home.example");
    await run(`DELETE FROM "${table}"`);
    await traces(ada.id, ada.email, days - 1);
    await purgeExpiredData(t.sql);
    expect(await count(table)).toBe(1);
    await run(`DELETE FROM entity_tag`);
    await run(`DELETE FROM access_review`);
    await run(`DELETE FROM sent_alert`);
    await run(`DELETE FROM "${table}"`);
    await traces(ada.id, ada.email, days + 1);
    await purgeExpiredData(t.sql);
    expect(await count(table)).toBe(0);
  });

  it("keeps what is still going on, however old", async () => {
    const ada = await t.person("ada@home.example");
    await traces(ada.id, ada.email, 4000);
    await run(`UPDATE support_request SET status = 'open', closed_at = NULL`);
    await run(`UPDATE organisation_request SET status = 'waiting', decided_at = NULL`);
    await purgeExpiredData(t.sql);
    expect(await count("support_request")).toBe(1);
    expect(await count("organisation_request")).toBe(1);
  });
});

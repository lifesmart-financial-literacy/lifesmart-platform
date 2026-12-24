import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeExternal } from "../src/orgs/core";
import { readOnce, remembering } from "../src/read-once";
import { sqlOrgStore } from "../src/orgs/sql";
import { usePgApp } from "./pg";

const t = usePgApp();

/**
 * Each query is an HTTP request to Neon, and Cloudflare allows a Worker 50 or 1,000 of them
 * depending on the plan. These are the numbers today with a little room. Going over means a page
 * asks something it already knows: look at what it asks before raising a number.
 */
const LIMITS = {
  member: {
    "/api/session": 10,
    "/": 33,
    "/security": 25,
    "/access": 25,
    "/org/oakfield": 30,
    "/org/oakfield/people": 27,
  },
  staff: {
    "/api/session": 11,
    "/admin": 34,
    "/admin/users": 23,
    "/admin/roles": 17,
    "/admin/orgs": 19,
    "/admin/audit": 20,
    "/admin/users/:id": 42,
  },
};

describe("how often pages ask the database", () => {
  let asked = 0;
  let restore = () => {};

  beforeAll(() => {
    // Below both our own SQL and Better Auth's, so it counts what Neon would be sent.
    let owner = PGlite.prototype as never as Record<string, unknown>;
    while (!Object.hasOwn(owner, "query")) owner = Object.getPrototypeOf(owner);
    const real = owner.query as (...args: unknown[]) => unknown;
    owner.query = function (...args: unknown[]) {
      asked += 1;
      return real.apply(this, args);
    };
    restore = () => (owner.query = real);
  });
  afterAll(() => restore());

  it("stays within what each page needs", async () => {
    const staff = await t.person("owner@lifesmart.example", { roles: ["owner"] });
    const member = await t.person("ada@oakfield.example");
    await t.sql.query(
      `INSERT INTO organisation (id, slug, name, kind, status)
       VALUES ('o', 'oakfield', 'Oakfield', 'school', 'active')`,
    );
    await makeExternal(
      sqlOrgStore((text, params) => t.sql.query(text, params)),
      member.id,
    );
    await t.sql.query(
      `INSERT INTO organisation_member (organisation_id, user_id, role) VALUES ('o', $1, 'owner')`,
      [member.id],
    );
    const over: string[] = [];
    for (const [who, person] of [
      ["member", member],
      ["staff", staff],
    ] as const) {
      for (const [path, limit] of Object.entries(LIMITS[who])) {
        const at = path.replace(":id", member.id);
        // The first visit also writes down that they were here.
        await person.get(at);
        asked = 0;
        expect((await person.get(at)).status, path).toBe(200);
        if (asked > limit) over.push(`${who} ${path}: ${asked}, the limit is ${limit}`);
      }
    }
    expect(over).toEqual([]);
  });
});

describe("asking once per request", () => {
  const setup = () => {
    const ask = vi.fn(async (text: string) => [{ text, n: ask.mock.calls.length }]);
    return { ask, query: remembering(ask) };
  };
  const READ = `SELECT * FROM "user" WHERE id = $1`;

  it("shares an answer within a request, not between two", async () => {
    const { ask, query } = setup();
    const once = () => readOnce(() => Promise.all([query(READ, ["a"]), query(READ, ["a"])]));
    await once();
    expect(ask).toHaveBeenCalledTimes(1);
    await once();
    expect(ask).toHaveBeenCalledTimes(2);
    await query(READ, ["a"]);
    await query(READ, ["a"]);
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it("tells different questions apart, and asks again after any change", async () => {
    const { ask, query } = setup();
    await readOnce(async () => {
      await query(READ, ["a"]);
      await query(READ, ["b"]);
      await query(READ, ["a"], { arrayMode: true });
      expect(ask).toHaveBeenCalledTimes(3);
      // A change to one table can change others through a trigger, so everything is forgotten.
      await query(`UPDATE session SET token = $1`, ["x"]);
      await query(READ, ["a"]);
      expect(ask).toHaveBeenCalledTimes(5);
      // Except for notes that are known to change nothing else.
      await query(`INSERT INTO admin_presence (session_id) VALUES ($1)`, ["s"]);
      await query(READ, ["a"]);
      expect(ask).toHaveBeenCalledTimes(6);
      await query(`SELECT gen_random_uuid()`);
      await query(`SELECT gen_random_uuid()`);
      expect(ask).toHaveBeenCalledTimes(8);
    });
  });

  it("asks again after a failure, and nobody can change someone else's rows", async () => {
    const ask = vi
      .fn<() => Promise<{ name: string }[]>>()
      .mockRejectedValueOnce(new Error("no answer"))
      .mockResolvedValue([{ name: "Ada" }]);
    const query = remembering(ask);
    await readOnce(async () => {
      await expect(query(READ)).rejects.toThrow("no answer");
      const [row] = await query(READ);
      row!.name = "changed";
      expect(await query(READ)).toEqual([{ name: "Ada" }]);
    });
  });

  it("a page shows a change made just before it was opened", async () => {
    const ada = await t.person("ada@visitor.example");
    await ada.get("/profile");
    await t.sql.query(`UPDATE "user" SET name = 'Grace Hopper' WHERE id = $1`, [ada.id]);
    expect(await (await ada.get("/profile")).text()).toContain("Grace Hopper");
  });
});

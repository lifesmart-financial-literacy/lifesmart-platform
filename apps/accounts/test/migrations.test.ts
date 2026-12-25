import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyMigrations,
  checksum,
  loadMigrations,
  migrationStatus,
  splitStatements,
} from "../scripts/lib/migrations.mjs";
import { createPglite } from "../scripts/lib/pglite.mjs";
import { LATEST_MIGRATION } from "../src/migration-version";

const file = (name: string, text: string) => ({
  name,
  checksum: checksum(text),
  statements: splitStatements(text),
});

describe("splitStatements", () => {
  it("does not split inside strings, identifiers, dollar quotes or comments", () => {
    const parts = splitStatements(`
      -- a comment; with a semicolon
      INSERT INTO a VALUES ('one; two', 'it''s; fine');
      /* block; comment */ CREATE TABLE "odd;name" (id text);
      CREATE FUNCTION f() RETURNS void AS $body$ BEGIN PERFORM 1; END; $body$ LANGUAGE plpgsql;
      SELECT $1::text
    `);
    expect(parts).toHaveLength(4);
    expect(parts[0]).toContain("it''s; fine");
    expect(parts[1]).toContain('"odd;name"');
    expect(parts[2]).toContain("PERFORM 1; END;");
    expect(parts[3]).toBe("SELECT $1::text");
  });
});

describe("migrations", () => {
  let db: Awaited<ReturnType<typeof createPglite>>;
  beforeAll(async () => {
    db = await createPglite({ migrate: false });
  }, 30_000);
  afterAll(() => db.pg.close());

  it("build a new database from nothing, once", async () => {
    const all = loadMigrations();
    expect(await applyMigrations(db.sql)).toEqual(all.map((m) => m.name));
    expect(await applyMigrations(db.sql)).toEqual([]);
    const status = await migrationStatus(db.sql);
    expect(status.applied).toHaveLength(all.length);
    expect(status.pending).toEqual([]);
  });

  it("adopt a database from before the ledger, where 0001 to 0020 already ran", async () => {
    await db.sql.query(`DELETE FROM schema_migrations WHERE name < '0021'`);
    const applied = await applyMigrations(db.sql);
    expect(applied).toHaveLength(20);
    expect((await migrationStatus(db.sql)).pending).toEqual([]);
  });

  it("roll back a file that fails half way, and do not record it", async () => {
    const all = loadMigrations();
    const bad = file("9999_bad.sql", `CREATE TABLE half_done (id text); SELECT * FROM nowhere;`);
    await expect(applyMigrations(db.sql, { migrations: [...all, bad] })).rejects.toThrow(
      /9999_bad\.sql failed and was rolled back/,
    );
    const [row] = await db.sql.query(`SELECT to_regclass('half_done') AS t`);
    expect(row!.t).toBeNull();
    expect((await migrationStatus(db.sql, [...all, bad])).pending.map((m) => m.name)).toEqual([
      "9999_bad.sql",
    ]);
  });

  it("refuse to run when an applied file was edited", async () => {
    const all = loadMigrations();
    const edited = all.map((m, i) => (i === 3 ? { ...m, checksum: "different" } : m));
    await expect(applyMigrations(db.sql, { migrations: edited })).rejects.toThrow(
      /Already applied, then edited: 0004/,
    );
  });

  it("have unique, ordered numbers, and the Worker knows the newest", () => {
    const names = loadMigrations().map((m) => m.name);
    const numbers = names.map((n) => n.slice(0, 4));
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(names.at(-1)).toBe(LATEST_MIGRATION);
  });
});

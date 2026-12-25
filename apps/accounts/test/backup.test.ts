import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { libpqEnv, query } from "../scripts/lib/backup.mjs";
import { loadMigrations } from "../scripts/lib/migrations.mjs";

/**
 * A real Postgres server, its tools and age. CI has them (.github/workflows/accounts.yml):
 *   BACKUP_TEST_URL=postgres://postgres:x@127.0.0.1:5432 npx vitest run test/backup.test.ts
 */
const server = process.env.BACKUP_TEST_URL;

describe.runIf(server)("backing up a real database", () => {
  const work = mkdtempSync(path.join(tmpdir(), "backup-test-"));
  const names = ["source", "scratch", "again", "tampered"].map((n) => `${n}_${process.pid}`);
  const [source, scratch, again, tampered] = names.map((n) => `${server}/${n}`) as [
    string,
    string,
    string,
    string,
  ];
  const key = path.join(work, "key.txt");
  let recipient = "";

  const backup = (args: string[], env: Record<string, string>) => {
    const done = spawnSync("node", ["scripts/backup.mjs", ...args], {
      encoding: "utf8",
      env: { ...process.env, BACKUP_BUCKET: "", DATABASE_URL: "", ...env },
    });
    return { ok: done.status === 0, text: done.stdout + done.stderr };
  };
  const save = (from: string, to: string) =>
    backup(["save", "--out", work], {
      DATABASE_URL: from,
      SCRATCH_DATABASE_URL: to,
      BACKUP_RECIPIENT: recipient,
    });

  beforeAll(() => {
    for (const name of names) query(`${server}/postgres`, `CREATE DATABASE ${name};`);
    const files = (loadMigrations() as { name: string }[]).map((m) =>
      readFileSync(path.join("migrations", m.name), "utf8"),
    );
    query(
      source,
      `CREATE TABLE schema_migrations (name text PRIMARY KEY);
       ${files.join("\n")}
       INSERT INTO schema_migrations VALUES ('0029_backups.sql');
       INSERT INTO "user" (id, name, email) SELECT 'u' || g, 'P', g || '@school.example' FROM generate_series(1, 500) g;
       INSERT INTO session (id, token, user_id, expires_at, updated_at) VALUES ('s', 'live-token', 'u1', now(), now());
       INSERT INTO audit_log (id, action, target, actor_email) SELECT 'a' || g, 'x', 'y', 'z' FROM generate_series(1, 50) g;`,
    );
    execFileSync("age-keygen", ["-o", key], { stdio: "ignore" });
    recipient = execFileSync("age-keygen", ["-y", key], { encoding: "utf8" }).trim();
  }, 60_000);

  afterAll(() => {
    for (const name of names) query(`${server}/postgres`, `DROP DATABASE IF EXISTS ${name};`);
    rmSync(work, { recursive: true, force: true });
  });

  it("saves a file that only the private key opens, and that brings everything back", () => {
    const saved = save(source, scratch);
    expect(saved.text).toContain("every table has the same number of rows");
    expect(saved.ok).toBe(true);
    const file = path.join(
      work,
      readdirSync(work).find((f) => f.endsWith(".age"))!,
    );
    expect(readFileSync(file).includes("school.example")).toBe(false);

    const back = backup(["restore", "--file", file, "--identity", key], {
      SCRATCH_DATABASE_URL: again,
      DATABASE_URL: source,
    });
    expect(back.text).toContain("Recorded");
    expect(query(again, `SELECT count(*) FROM "user";`)).toBe("500");
    expect(query(again, `SELECT count(*) FROM session;`)).toBe("0");
    expect(query(source, `SELECT string_agg(kind, ',' ORDER BY kind) FROM backup_run;`)).toBe(
      "backup,restore",
    );

    // Never over something that is already there.
    const twice = backup(["restore", "--file", file, "--identity", key], {
      SCRATCH_DATABASE_URL: again,
    });
    expect(twice.ok).toBe(false);
    expect(twice.text).toContain("not empty");

    const wrong = path.join(work, "wrong.txt");
    execFileSync("age-keygen", ["-o", wrong], { stdio: "ignore" });
    expect(
      backup(["restore", "--file", file, "--identity", wrong], { SCRATCH_DATABASE_URL: tampered })
        .ok,
    ).toBe(false);
  }, 60_000);

  it("does not record a backup whose audit log was changed", () => {
    query(
      source,
      `ALTER TABLE audit_log DISABLE TRIGGER USER;
       UPDATE audit_log SET action = 'changed' WHERE id = 'a7';
       ALTER TABLE audit_log ENABLE TRIGGER USER;`,
    );
    const before = query(source, `SELECT count(*) FROM backup_run;`);
    const saved = save(source, tampered);
    expect(saved.ok).toBe(false);
    expect(saved.text).toContain("audit log does not match its chain");
    expect(query(source, `SELECT count(*) FROM backup_run;`)).toBe(before);
  }, 60_000);
});

describe("database addresses", () => {
  it("are turned into settings, and pooled ones are refused", () => {
    expect(
      libpqEnv("postgresql://me:p%40ss@db.example/main?sslmode=require&channel_binding=require"),
    ).toEqual({
      PGHOST: "db.example",
      PGPORT: "5432",
      PGUSER: "me",
      PGPASSWORD: "p@ss",
      PGDATABASE: "main",
      PGSSLMODE: "require",
      PGCHANNELBINDING: "require",
    });
    expect(() => libpqEnv("postgresql://a:b@ep-x-pooler.eu.neon.tech/c")).toThrow(/direct/);
  });

  it("never show the password when something fails", () => {
    const done = spawnSync(
      "node",
      ["scripts/backup.mjs", "restore", "--file", "x", "--identity", "y"],
      {
        encoding: "utf8",
        env: { ...process.env, SCRATCH_DATABASE_URL: "postgres://a:hunter2@127.0.0.1:1/x" },
      },
    );
    expect(done.status).toBe(1);
    expect(done.stdout + done.stderr).not.toContain("hunter2");
  });
});

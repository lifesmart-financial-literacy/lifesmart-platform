#!/usr/bin/env node
// Backups of the accounts database. The steps for people are in docs/infrastructure/backups.md.
//
//   npm run db:backup -- save     dump, restore into an empty database, count, encrypt, upload
//   npm run db:backup -- restore --file <f.age> --identity <key file>
//                                 decrypt and restore a saved file into an empty database
//
// Settings, from the environment so that nothing secret is typed on the command line:
//   DATABASE_URL          the database to save, by its direct (not pooled) address
//   SCRATCH_DATABASE_URL  an empty database to restore into. `save` leaves it full.
//   BACKUP_RECIPIENT      the age public key to encrypt to. The private key is never needed here.
//   BACKUP_BUCKET         the R2 bucket. Without it the encrypted file stays in --out.
//   PG_BIN                where the Postgres tools are, when not on the path
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { compare, dump, inspect, query, restore, sha256, total } from "./lib/backup.mjs";

const need = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const args = process.argv.slice(3);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const say = (text) => console.log(text);
const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;

function command(name, list) {
  const done = spawnSync(name, list, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (done.error) throw new Error(`${name}: ${done.error.message}`);
  if (done.status !== 0) throw new Error(`${name} failed: ${done.stderr.trim().slice(-600)}`);
  return done.stdout;
}

/** Tells the Worker, which warns when it has not heard for too long. */
function record(url, kind, file, bytes, rows, started) {
  const who = process.env.GITHUB_RUN_ID ? `run ${process.env.GITHUB_RUN_ID}` : userInfo().username;
  const values = [randomUUID(), kind, file, bytes, rows, Math.round((Date.now() - started) / 1000)];
  query(
    url,
    `INSERT INTO backup_run (id, kind, file, bytes, rows, seconds, made_by)
     VALUES (${[...values, who].map(quote).join(", ")});`,
  );
}

function sound(before, url) {
  const after = inspect(url);
  const problems = before ? compare(before, after.counts) : [];
  if (!after.audit) problems.push("the audit log does not match its chain");
  if (problems.length) throw new Error(`The restored copy is wrong. ${problems.join(". ")}`);
  return after;
}

const commands = {
  async save(work) {
    const started = Date.now();
    const url = need("DATABASE_URL");
    const scratch = need("SCRATCH_DATABASE_URL");
    const recipient = need("BACKUP_RECIPIENT");
    const plain = path.join(work, "accounts.dump");
    const counts = await dump(url, plain);
    say(`Saved ${total(counts)} rows from ${Object.keys(counts).length} tables`);
    restore(plain, scratch);
    const { latest } = sound(counts, scratch);
    say(`Restored into an empty database, and every table has the same number of rows (${latest})`);

    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const name = `accounts-${stamp}.dump.age`;
    const sealed = path.join(option("out") ?? work, name);
    command("age", ["--recipient", recipient, "--output", sealed, plain]);
    const bucket = process.env.BACKUP_BUCKET?.trim();
    if (bucket) {
      const key = `${bucket}/accounts/${name}`;
      const back = path.join(work, "back.age");
      command("npx", ["wrangler", "r2", "object", "put", key, "--file", sealed, "--remote"]);
      command("npx", ["wrangler", "r2", "object", "get", key, "--file", back, "--remote"]);
      if ((await sha256(back)) !== (await sha256(sealed)))
        throw new Error("What R2 gave back is not what was sent");
      say(`Uploaded ${key} and read it back`);
    } else if (option("out")) say(`Wrote ${sealed}`);
    else throw new Error("Set BACKUP_BUCKET, or say where to keep the file with --out");
    record(url, "backup", name, statSync(sealed).size, total(counts), started);
  },

  async restore(work) {
    const started = Date.now();
    const [file, identity] = [option("file"), option("identity")];
    if (!file || !identity) throw new Error("restore needs --file and --identity");
    const scratch = need("SCRATCH_DATABASE_URL");
    const plain = path.join(work, "accounts.dump");
    command("age", ["--decrypt", "--identity", identity, "--output", plain, file]);
    restore(plain, scratch);
    const { counts, latest } = sound(null, scratch);
    const seconds = Math.round((Date.now() - started) / 1000);
    say(`Restored ${total(counts)} rows in ${seconds}s. Newest migration: ${latest}`);
    if (process.env.DATABASE_URL) {
      record(
        need("DATABASE_URL"),
        "restore",
        path.basename(file),
        statSync(file).size,
        total(counts),
        started,
      );
      say("Recorded. Admin, System shows when this was last done.");
    } else say("Not recorded, because DATABASE_URL is not set");
  },
};

const work = mkdtempSync(path.join(tmpdir(), "accounts-backup-"));
try {
  const command = commands[process.argv[2]];
  if (!command)
    throw new Error("Say save or restore. The top of scripts/backup.mjs explains both.");
  await command(work);
} catch (error) {
  console.error(String(error.message).replace(/postgres(ql)?:\/\/\S+/g, "<database url>"));
  process.exitCode = 1;
} finally {
  // The dump is not encrypted, so it never outlives this run.
  rmSync(work, { recursive: true, force: true });
}

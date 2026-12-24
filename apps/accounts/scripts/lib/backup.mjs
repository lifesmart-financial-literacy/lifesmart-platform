// Backing up and restoring the accounts database with Postgres's own tools. See scripts/backup.mjs.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";

/**
 * Who is signed in right now is left out: bringing it back would also bring back sessions that
 * were ended since. After a restore everybody signs in again. Rate limit counts are left out too.
 */
export const LEFT_OUT = [
  "session",
  "session_auth",
  "verification",
  "oauth_refresh_token",
  "oauth_access_token",
  "oauth_client_assertion",
  "step_up",
  "step_up_challenge",
  "view_as",
  "admin_presence",
  "rate_counter",
];

const PASSED_ON = {
  sslmode: "PGSSLMODE",
  channel_binding: "PGCHANNELBINDING",
  options: "PGOPTIONS",
  host: "PGHOST",
};

/** As settings, so the password never shows in a list of running programs. */
export function libpqEnv(url) {
  const u = new URL(url);
  const env = {
    PGHOST: decodeURIComponent(u.hostname),
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
  };
  for (const [name, value] of u.searchParams) {
    if (PASSED_ON[name]) env[PASSED_ON[name]] = value;
  }
  if (/-pooler\./.test(env.PGHOST))
    throw new Error("Use the direct database address, not the pooled one (no -pooler in the host)");
  return env;
}

const tool = (name) => (process.env.PG_BIN ? path.join(process.env.PG_BIN, name) : name);

/** Runs one of Postgres's tools and gives back what it printed. */
export function run(name, args, url, input) {
  const done = spawnSync(tool(name), args, {
    env: { ...process.env, ...(url ? libpqEnv(url) : {}) },
    encoding: "utf8",
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (done.error) throw new Error(`${name}: ${done.error.message}`);
  if (done.status !== 0)
    throw new Error(`${name} failed: ${done.stderr.trim().split("\n").slice(-4).join(" ")}`);
  return done.stdout;
}

export const query = (url, text) =>
  run("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1"], url, text).trim();

/** psql kept open, so that the dump and the counts see the same moment. */
function openPsql(url) {
  const child = spawn(tool("psql"), ["-XqAt", "-v", "ON_ERROR_STOP=1"], {
    env: { ...process.env, ...libpqEnv(url) },
  });
  let out = "";
  let err = "";
  let wake = () => {};
  child.stdout.on("data", (d) => ((out += d), wake()));
  child.stderr.on("data", (d) => (err += d));
  const ended = new Promise((resolve) => child.on("close", resolve)).then(() => {
    wake();
    return true;
  });
  let over = false;
  void ended.then(() => (over = true));
  return {
    async ask(text) {
      out = "";
      child.stdin.write(`${text}\n\\echo <<done>>\n`);
      while (!out.includes("<<done>>")) {
        if (over) throw new Error(`psql stopped: ${err.trim()}`);
        await new Promise((resolve) => (wake = resolve));
      }
      return out.replace("<<done>>", "").trim();
    },
    end: () => (child.stdin.end("\\q\n"), ended),
  };
}

const COUNTS = `SELECT coalesce(json_object_agg(t, n), '{}') FROM (
  SELECT c.relname AS t, (xpath('/row/n/text()',
    query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS n
  FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
  WHERE s.nspname = 'public' AND c.relkind = 'r' AND c.relname <> ALL ('{${LEFT_OUT.join(",")}}')) x;`;

/** Writes `file` and returns how many rows each table had at that moment. */
export async function dump(url, file) {
  const psql = openPsql(url);
  try {
    await psql.ask("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;");
    const snapshot = await psql.ask("SELECT pg_export_snapshot();");
    const counts = JSON.parse(await psql.ask(COUNTS));
    run(
      "pg_dump",
      [
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        `--snapshot=${snapshot}`,
        ...LEFT_OUT.map((t) => `--exclude-table-data=public.${t}`),
        `--file=${file}`,
      ],
      url,
    );
    return counts;
  } finally {
    await psql.end();
  }
}

/** Fills an empty database. Refuses one with tables in it. */
export function restore(file, url) {
  const tables = query(
    url,
    `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';`,
  );
  if (tables !== "0") throw new Error("That database is not empty. Restore into a new one.");
  run(
    "pg_restore",
    [
      "--no-owner",
      "--no-privileges",
      "--single-transaction",
      "--exit-on-error",
      `--dbname=${libpqEnv(url).PGDATABASE}`,
      file,
    ],
    url,
  );
}

/** What is wrong with a restored database, in words. Empty when it is sound. */
export function compare(before, after) {
  const problems = [];
  for (const table of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[table] !== after[table])
      problems.push(
        `${table}: ${before[table] ?? "missing"} rows became ${after[table] ?? "missing"}`,
      );
  }
  return problems;
}

/** Counts every row, and has the audit log check its own chain. */
export function inspect(url) {
  const counts = JSON.parse(query(url, COUNTS));
  const broken = query(url, `SELECT count(*) FROM audit_log_breaks();`);
  const latest = query(url, `SELECT max(name) FROM schema_migrations;`);
  return { counts, latest, audit: broken === "0" };
}

export const total = (counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);

export async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

// Migration ledger. Shared by scripts/migrate.mjs, the tests, the seed script and CI.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations/", import.meta.url));

const LEDGER = `CREATE TABLE IF NOT EXISTS "schema_migrations" (
  "name" text PRIMARY KEY,
  "checksum" text NOT NULL,
  "applied_at" timestamptz NOT NULL DEFAULT now()
)`;

/** Line endings do not count as a change. */
export function checksum(text) {
  return createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
}

/**
 * Splits a file into statements. Understands quoted strings, quoted identifiers, dollar
 * quoting and both comment styles, so a semicolon inside any of them is not a boundary.
 */
export function splitStatements(text) {
  const out = [];
  let current = "";
  let i = 0;
  const take = (end) => {
    current += text.slice(i, end);
    i = end;
  };
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    const ch = text[i];
    if (two === "--") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
    } else if (two === "/*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) throw new Error("Unterminated block comment");
      i = end + 2;
    } else if (ch === "'" || ch === '"') {
      let end = i + 1;
      for (;;) {
        end = text.indexOf(ch, end);
        if (end === -1) throw new Error(`Unterminated ${ch} quote`);
        if (text[end + 1] !== ch) break;
        end += 2;
      }
      take(end + 1);
    } else if (ch === "$") {
      const tag = /^\$(?:[A-Za-z_]\w*)?\$/.exec(text.slice(i))?.[0];
      if (!tag) {
        take(i + 1);
        continue;
      }
      const end = text.indexOf(tag, i + tag.length);
      if (end === -1) throw new Error(`Unterminated ${tag} block`);
      take(end + tag.length);
    } else if (ch === ";") {
      if (current.trim()) out.push(current.trim());
      current = "";
      i += 1;
    } else {
      take(i + 1);
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

export function loadMigrations(dir = MIGRATIONS_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => {
      const text = readFileSync(join(dir, name), "utf8");
      return { name, checksum: checksum(text), statements: splitStatements(text) };
    });
}

/** Applied, pending, changed since it was applied, and in the ledger but not in the repo. */
export async function migrationStatus(sql, migrations = loadMigrations()) {
  const [found] = await sql.query(`SELECT to_regclass('schema_migrations') IS NOT NULL AS present`);
  const rows = found?.present
    ? await sql.query(`SELECT name, checksum, applied_at FROM schema_migrations ORDER BY name`)
    : [];
  const ledger = new Map(rows.map((r) => [r.name, r]));
  const known = new Set(migrations.map((m) => m.name));
  return {
    hasLedger: Boolean(found?.present),
    applied: migrations.filter((m) => ledger.get(m.name)?.checksum === m.checksum),
    pending: migrations.filter((m) => !ledger.has(m.name)),
    changed: migrations.filter(
      (m) => ledger.has(m.name) && ledger.get(m.name).checksum !== m.checksum,
    ),
    unknown: rows.map((r) => r.name).filter((name) => !known.has(name)),
  };
}

/**
 * Applies pending files only, each in one transaction together with its ledger row, so a
 * failure leaves neither a half-applied file nor a false record.
 *
 * A database from before the ledger has every file pending. Files 0001 to 0020 are written to
 * be re-runnable (that is how they were always deployed), so the first run replays and records
 * them. Files after that run exactly once.
 */
export async function applyMigrations(sql, { migrations = loadMigrations(), log = () => {} } = {}) {
  const status = await migrationStatus(sql, migrations);
  if (status.changed.length) {
    throw new Error(
      `Already applied, then edited: ${status.changed.map((m) => m.name).join(", ")}. ` +
        "Add a new migration instead of changing an applied one.",
    );
  }
  await sql.query(LEDGER);
  for (const m of status.pending) {
    try {
      await sql.transaction([
        ...m.statements.map((text) => ({ text })),
        {
          text: `INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)`,
          params: [m.name, m.checksum],
        },
      ]);
    } catch (error) {
      throw new Error(`${m.name} failed and was rolled back: ${error.message}`, { cause: error });
    }
    log(`applied ${m.name} (${m.statements.length} statements)`);
  }
  return status.pending.map((m) => m.name);
}

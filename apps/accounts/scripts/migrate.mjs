#!/usr/bin/env node
// Applies pending migrations/*.sql to DATABASE_URL and records them in schema_migrations.
//   npm run db:migrate              apply what is pending
//   npm run db:migrate -- --status  list applied, pending and edited files
//   npm run db:migrate -- --check   same, and exit 1 when the database is behind this checkout
// Never prints the URL.
import { neon } from "@neondatabase/serverless";
import { applyMigrations, loadMigrations, migrationStatus } from "./lib/migrations.mjs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const client = neon(url);
const sql = {
  query: (text, params = []) => client.query(text, params),
  transaction: (statements) =>
    client.transaction(statements.map((s) => client.query(s.text, s.params ?? []))),
};

const check = process.argv.includes("--check");
try {
  if (check || process.argv.includes("--status")) {
    const status = await migrationStatus(sql, loadMigrations());
    if (!status.hasLedger) console.log("No ledger yet: this database predates schema_migrations.");
    console.log(`applied: ${status.applied.length}`);
    for (const m of status.pending) console.log(`pending: ${m.name}`);
    for (const m of status.changed) console.log(`edited after it was applied: ${m.name}`);
    for (const name of status.unknown) console.log(`applied but not in this checkout: ${name}`);
    if (check && (status.pending.length || status.changed.length)) {
      console.error("The database is behind this checkout.");
      process.exit(1);
    }
  } else {
    const applied = await applyMigrations(sql, { log: console.log });
    console.log(applied.length ? `${applied.length} applied` : "Nothing to apply");
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

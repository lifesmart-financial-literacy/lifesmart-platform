#!/usr/bin/env node
// Deletes audit_log rows older than the configured retention period in one database call.
// The monthly accounts audit cleanup workflow runs this, and it can be run by hand:
//
//   DATABASE_URL=... npm run db:purge-audit
//
// One query and one statement. purge_audit_log keeps the chain seal and leaves the rest of the
// chain linked, and rows still waiting for an audit copy stay until they have been copied.
import { neon } from "@neondatabase/serverless";
import { fileURLToPath } from "node:url";

export const FALLBACK_AUDIT_DAYS = 30;

/** One statement: one function call deletes old rows, then records when retention last ran. */
export const PURGE_AUDIT_SQL = `
WITH copied AS (
  SELECT min(seq) AS seq FROM audit_copy
), purged AS (
  SELECT purge_audit_log(
    coalesce((SELECT audit_retention_days FROM log_settings WHERE id = 'default'), 30),
    (SELECT seq FROM copied)
  ) AS removed
), stamped AS (
  UPDATE log_settings SET last_purged_at = now() WHERE id = 'default' RETURNING 1
)
SELECT removed FROM purged`;

export function purgeAudit(client) {
  return client.query(PURGE_AUDIT_SQL);
}

async function main() {
  if (process.argv.length > 2) throw new Error("Usage: npm run db:purge-audit");
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is not set");
  const rows = await purgeAudit(neon(url));
  const removed = Number(rows[0]?.removed ?? 0);
  console.log(`Removed ${removed} audit log row${removed === 1 ? "" : "s"}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message.replace(/postgres(ql)?:\/\/\S+/g, "<database url>"));
    process.exitCode = 1;
  });
}

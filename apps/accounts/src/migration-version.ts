/**
 * Newest file in migrations/. The readiness check compares it with the database ledger, so a
 * deploy that ran ahead of its migrations is visible. test/migrations.test.ts keeps it honest.
 */
export const LATEST_MIGRATION = "0025_organisation_portal.sql";

import type { ToolSql } from "./pglite.mjs";

export interface Migration {
  name: string;
  checksum: string;
  statements: string[];
}
export const MIGRATIONS_DIR: string;
export function checksum(text: string): string;
export function splitStatements(text: string): string[];
export function loadMigrations(dir?: string): Migration[];
export function migrationStatus(
  sql: ToolSql,
  migrations?: Migration[],
): Promise<{
  hasLedger: boolean;
  applied: Migration[];
  pending: Migration[];
  changed: Migration[];
  unknown: string[];
}>;
export function applyMigrations(
  sql: ToolSql,
  opts?: { migrations?: Migration[]; log?: (line: string) => void },
): Promise<string[]>;

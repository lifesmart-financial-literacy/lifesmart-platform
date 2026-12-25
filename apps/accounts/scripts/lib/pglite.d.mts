import type { PGlite } from "@electric-sql/pglite";

export interface ToolSql {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  transaction(
    statements: { text: string; params?: unknown[] }[],
  ): Promise<Record<string, unknown>[][]>;
}
export function pgliteSql(pg: PGlite): ToolSql;
export function createPglite(opts?: {
  dataDir?: string;
  migrate?: boolean;
}): Promise<{ pg: PGlite; sql: ToolSql }>;

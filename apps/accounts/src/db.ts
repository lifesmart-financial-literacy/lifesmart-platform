import { neon } from "@neondatabase/serverless";
import type { Env } from "./env";
import { forgetReads, remembering } from "./read-once";

/**
 * The one place that opens the accounts database.
 *
 * Every store talks to `Sql`, never to a driver, so the same SQL runs on Neon in the Worker
 * and on in-process Postgres in tests, the seed script and the browser suite.
 */
export type Row = Record<string, unknown>;

export interface Statement {
  text: string;
  params?: unknown[];
}

export interface Sql {
  query(text: string, params?: unknown[]): Promise<Row[]>;
  /** Runs every statement in one transaction and returns the rows of each. */
  transaction(statements: Statement[]): Promise<Row[][]>;
}

export type SqlConnector = (env: Pick<Env, "DATABASE_URL">) => Sql;

const neonConnector: SqlConnector = (env) => {
  const client = neon(env.DATABASE_URL);
  return {
    query: async (text, params = []) => (await client.query(text, params)) as Row[],
    transaction: async (statements) =>
      statements.length
        ? ((await client.transaction(
            statements.map((s) => client.query(s.text, s.params ?? [])),
          )) as Row[][])
        : [],
  };
};

let connector: SqlConnector = neonConnector;

export function connect(env: Pick<Env, "DATABASE_URL">): Sql {
  const sql = connector(env);
  return {
    query: remembering((text, params) => sql.query(text, params)),
    transaction: (statements) => sql.transaction(statements).finally(forgetReads),
  };
}

/** Tests and local tools only: point every store at another database. Null restores Neon. */
export function useSqlConnector(next: SqlConnector | null): void {
  connector = next ?? neonConnector;
}

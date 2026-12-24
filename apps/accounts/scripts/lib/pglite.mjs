// In-process Postgres with every migration applied. For tests, the local seed and the browser suite.
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { applyMigrations } from "./migrations.mjs";

/** `Sql` (src/db.ts) on top of PGlite. */
export function pgliteSql(pg) {
  return {
    query: async (text, params = []) => (await pg.query(text, params)).rows,
    transaction: (statements) =>
      pg.transaction(async (tx) => {
        const out = [];
        for (const s of statements) out.push((await tx.query(s.text, s.params ?? [])).rows);
        return out;
      }),
  };
}

export async function createPglite({ dataDir, migrate = true } = {}) {
  const pg = await PGlite.create({ dataDir, extensions: { pg_trgm } });
  const sql = pgliteSql(pg);
  if (migrate) await applyMigrations(sql);
  return { pg, sql };
}

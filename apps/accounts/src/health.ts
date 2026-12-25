import { currentSecret } from "./secrets";
import type { Sql } from "./db";
import type { Env } from "./env";
import { errorFields, log } from "./observability";
import { LATEST_MIGRATION } from "./migration-version";

export interface HealthCheck {
  name: "database" | "schema" | "config" | "secrets";
  ok: boolean;
  /** Staff only: may name a missing setting or migration. */
  detail: string;
  ms?: number;
}

const DB_TIMEOUT_MS = 3000;

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`No answer in ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function configProblems(env: Env): string[] {
  const problems: string[] = [];
  if ((env.BETTER_AUTH_SECRET ?? "").length < 32) problems.push("BETTER_AUTH_SECRET is too short");
  try {
    if (currentSecret(env).length < 32) problems.push("The newest secret is too short");
  } catch (error) {
    problems.push((error as Error).message);
  }
  if (
    !/^https:\/\//.test(env.ACCOUNTS_URL ?? "") &&
    !/localhost|127\.0\.0\.1/.test(env.ACCOUNTS_URL ?? "")
  )
    problems.push("ACCOUNTS_URL is not https");
  if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET))
    problems.push("Only one of GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET is set");
  if (Boolean(env.MICROSOFT_CLIENT_ID) !== Boolean(env.MICROSOFT_CLIENT_SECRET))
    problems.push("Only one of MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET is set");
  return problems;
}

/** Can this Worker actually sign someone in right now? */
export async function checkHealth(
  env: Env,
  sql: Sql,
): Promise<{ ok: boolean; checks: HealthCheck[] }> {
  const checks: HealthCheck[] = [];
  const started = Date.now();
  try {
    await withTimeout(sql.query("SELECT 1"), DB_TIMEOUT_MS);
    checks.push({ name: "database", ok: true, detail: "Reachable", ms: Date.now() - started });
    const [row] = await withTimeout(
      sql.query(`SELECT max(name) AS latest FROM schema_migrations`),
      DB_TIMEOUT_MS,
    ).catch(() => [{ latest: null }]);
    const latest = (row?.latest as string | null) ?? null;
    checks.push({
      name: "schema",
      ok: latest !== null && latest >= LATEST_MIGRATION,
      detail:
        latest === null
          ? "No migration ledger. Run npm run db:migrate."
          : latest >= LATEST_MIGRATION
            ? latest
            : `Database is at ${latest}, this build needs ${LATEST_MIGRATION}`,
    });
  } catch (error) {
    log("error", "health.database_unreachable", errorFields(error));
    checks.push({
      name: "database",
      ok: false,
      detail: String(errorFields(error).message),
      ms: Date.now() - started,
    });
  }
  const problems = configProblems(env);
  checks.push({ name: "config", ok: !problems.length, detail: problems.join(". ") || "Complete" });
  return { ok: checks.every((c) => c.ok), checks };
}

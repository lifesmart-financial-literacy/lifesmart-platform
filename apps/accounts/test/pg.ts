import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { createPglite } from "../scripts/lib/pglite.mjs";
import { neonAccessStore } from "../src/access";
import { neonAnalyticsQuery } from "../src/analytics-api";
import { createApp } from "../src/app";
import { createAuth } from "../src/auth";
import type { Sql } from "../src/db";
import { connect, useSqlConnector } from "../src/db";
import type { Env } from "../src/env";
import { neonAnalyticsStore } from "../src/first-party-analytics";
import { neonKeyStore } from "../src/keys";
import { neonLinkStore } from "../src/links";
import { neonMfaStore } from "../src/mfa";
import { oidcSchema } from "../src/oidcSchema";
import { rememberingClient } from "../src/read-once";
import { schema } from "../src/schema";
import { withContracts } from "./contract";
import { ACCOUNTS, BREACH_URL, cookieFrom, json, makeEnv } from "./helpers";

export interface SentMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * The real app on real Postgres (in process) with every migration applied: Better Auth, the
 * stores and the SQL are the ones production runs. One database per file, emptied per test.
 */
export function usePgApp(overrides: Partial<Env> = {}) {
  type Database = Awaited<ReturnType<typeof createPglite>>;
  let db: Database;
  let tables = "";
  let reference: { table: string; rows: Record<string, unknown>[] }[] = [];
  const mails: SentMail[] = [];
  const requests: { url: string; init?: RequestInit }[] = [];
  let respond: ((url: string, init?: RequestInit) => Response | Promise<Response> | null) | null =
    null;

  // Rows that migrations insert, which emptying the tables would lose.
  const SEEDED = ["role", "role_permission", "organisation", "onboarding_settings", "log_settings"];

  const env = makeEnv({
    SIGNUP_MODE: "open",
    RESEND_API_KEY: "re_test",
    OIDC_PROVIDER_ENABLED: "true",
    ...overrides,
  });

  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    requests.push({ url, init });
    const custom = await respond?.(url, init);
    if (custom) return custom;
    if (url.startsWith(BREACH_URL)) return new Response("");
    if (url === "https://api.resend.com/emails") {
      const body = JSON.parse(String(init?.body)) as SentMail & { to: string[] };
      mails.push({ ...body, to: body.to[0]! });
      return Response.json({ id: `mail_${mails.length}_${crypto.randomUUID().slice(0, 8)}` });
    }
    throw new Error(`Unexpected request in a test: ${url}`);
  }) as typeof fetch;

  beforeAll(async () => {
    db = await createPglite();
    useSqlConnector(() => db.sql as Sql);
    const rows = await db.sql.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
    );
    tables = rows.map((r: Record<string, unknown>) => `"${r.tablename}"`).join(", ");
    reference = [];
    for (const table of SEEDED) {
      reference.push({ table, rows: await db.sql.query(`SELECT * FROM "${table}"`) });
    }
  }, 30_000);

  beforeEach(async () => {
    mails.length = 0;
    requests.length = 0;
    respond = null;
    await db.sql.query(`TRUNCATE ${tables} CASCADE`);
    for (const { table, rows } of reference) {
      for (const row of rows) {
        await db.sql.query(
          `INSERT INTO "${table}" SELECT * FROM jsonb_populate_record(NULL::"${table}", $1::jsonb)`,
          [JSON.stringify(row)],
        );
      }
    }
  });

  afterAll(async () => {
    useSqlConnector(null);
    await db?.pg.close();
  });

  const all = { ...schema, ...oidcSchema };
  const auth = (e: Env) =>
    createAuth(e, {
      database: drizzleAdapter(drizzle(rememberingClient(db.pg), { schema: all }), {
        provider: "pg",
        schema: all,
      }),
      analytics: neonAnalyticsStore(e),
      mfa: neonMfaStore(e),
      rateLimit: false,
      sql: connect(e),
      fetch: fakeFetch,
    });
  const app = createApp({
    auth,
    links: neonLinkStore,
    access: neonAccessStore,
    analytics: neonAnalyticsStore,
    analyticsQuery: neonAnalyticsQuery,
    keys: neonKeyStore,
    mfa: neonMfaStore,
    sql: connect,
    fetch: fakeFetch,
  });

  const checked = withContracts(app);
  const request = (path: string, init: RequestInit = {}, e: Env = env) =>
    checked.request(new URL(path, ACCOUNTS).toString(), init, e);

  /** Signs up through the real endpoint. `roles` are staff access levels, set directly. */
  async function person(
    email: string,
    opts: { name?: string; password?: string; roles?: string[] } = {},
  ) {
    const password = opts.password ?? "correct horse battery staple";
    const res = await request(
      "/api/auth/sign-up/email",
      json({ email, password, name: opts.name ?? email.split("@")[0] }),
    );
    if (res.status !== 200) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
    const { user } = (await res.json()) as { user: { id: string; email: string } };
    if (opts.roles) {
      const access = neonAccessStore(env);
      await access.ensureSystemRoles();
      await access.setUserRoleIds(user.id, opts.roles);
    }
    const cookie = cookieFrom(res);
    return {
      id: user.id,
      email,
      password,
      cookie,
      get: (path: string) => request(path, { headers: { cookie } }),
      post: (path: string, body: unknown = {}) => request(path, json(body, ACCOUNTS, cookie)),
    };
  }

  return {
    env,
    mails,
    requests,
    app,
    request,
    person,
    auth: () => auth(env),
    access: () => neonAccessStore(env),
    fetch: fakeFetch,
    get sql() {
      return db.sql as Sql;
    },
    /** Answer an outbound request the app makes. Return null to fall through to the defaults. */
    onFetch: (fn: typeof respond) => {
      respond = fn;
    },
  };
}

import { withContracts } from "./contract";
import { memoryAdapter } from "better-auth/adapters/memory";
import { generateKeyPairSync } from "node:crypto";
import { createApp } from "../src/app";
import type { Deps } from "../src/app";
import { createAuth } from "../src/auth";
import type { Sql } from "../src/db";
import type { Env } from "../src/env";
import { memoryLinkStore } from "../src/links";
import { memoryAccessStore } from "../src/access";
import { memoryAnalyticsQuery } from "../src/analytics-api";
import { memoryKeyStore } from "../src/keys";
import { memoryAnalyticsStore } from "../src/first-party-analytics";
import { memoryMfaStore } from "../src/mfa";

export const ACCOUNTS = "https://accounts.lifesmartfinance.com";
export const HOME = "https://home.lifesmartfinance.com";

export function testKeys() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKey,
  };
}

export function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DATABASE_URL: "postgres://unused",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123456789",
    ACCOUNTS_URL: ACCOUNTS,
    COOKIE_DOMAIN: "lifesmartfinance.com",
    COOKIE_PREFIX: "lifesmart",
    EXTRA_TRUSTED_ORIGINS: "http://localhost:3000",
    // Most flow tests predate restricted sign-up; access.test.ts covers "invite" (the default).
    SIGNUP_MODE: "open",
    ...overrides,
  };
}

/**
 * A database with nothing in it. Features that only live in SQL see no rows: no limits, no
 * policies, no flags. Tests of those features use makePgApp (test/pg.ts), which runs real SQL.
 */
export const emptySql: Sql = {
  query: async () => [],
  transaction: async (statements) => statements.map(() => []),
};

/** App wired to in-memory Better Auth + link store; one instance per test. */
export function makeApp(fetchImpl?: typeof fetch) {
  const db: Record<string, unknown[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
    twoFactor: [],
    passkey: [],
  };
  const database = memoryAdapter(db);
  const answer = fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).startsWith(BREACH_URL)
      ? new Response("")
      : answer(input, init)) as typeof fetch;
  const links = memoryLinkStore();
  const access = memoryAccessStore();
  const keys = memoryKeyStore();
  const analytics = memoryAnalyticsStore();
  const analyticsQuery = memoryAnalyticsQuery();
  const mfa = memoryMfaStore();
  const deps: Partial<Deps> = {
    auth: (env) =>
      createAuth(env, {
        database,
        links,
        access,
        analytics,
        mfa,
        rateLimit: false,
        sql: emptySql,
        ...(fetchImpl ? { fetch: fetchImpl } : {}),
      }),
    links: () => links,
    access: () => access,
    keys: () => keys,
    analytics: () => analytics,
    analyticsQuery: () => analyticsQuery,
    mfa: () => mfa,
    sql: () => emptySql,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  };
  return {
    app: withContracts(createApp(deps)),
    db,
    links,
    access,
    keys,
    analytics,
    analyticsQuery,
    mfa,
  };
}

/** Tests never ask the real breached password service. */
export const BREACH_URL = "https://api.pwnedpasswords.com/";

/** Joins Set-Cookie headers into a Cookie header value. */
export function cookieFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

export function json(body: unknown, origin = ACCOUNTS, cookie?: string): RequestInit {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  };
}

/** Makes an account an admin the way the admin area does: by giving it the Admin level. */
export async function grantAdmin(
  made: Pick<ReturnType<typeof makeApp>, "db" | "access">,
  email: string,
) {
  const user = (made.db.user as { id: string; email: string; role?: string }[]).find(
    (u) => u.email === email,
  );
  if (!user) throw new Error(`No account for ${email}`);
  // The real store copies the level to this column.
  user.role = "admin";
  await made.access.setUserRoleIds(user.id, ["admin"]);
}

import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import type { Env } from "./env";
import type { LinkStore } from "./links";
import { neonLinkStore } from "./links";
import { legacyMigrationHook } from "./migration";
import { betterAuthTrustedOrigins } from "./origins";
import { schema } from "./schema";

export type Database = NonNullable<BetterAuthOptions["database"]>;

export function cookiePrefix(env: Env): string {
  return env.COOKIE_PREFIX?.trim() || "lifesmart";
}

/** Better Auth database adapter for Neon (HTTP driver: no connection to open or close). */
export function neonDatabase(env: Env): Database {
  const db = drizzle(neon(env.DATABASE_URL), { schema });
  return drizzleAdapter(db, { provider: "pg", schema });
}

/**
 * The one Better Auth configuration for accounts.lifesmartfinance.com.
 *
 * A factory, because Worker bindings only exist per request. Cheap to call.
 * Dependencies are injectable so tests run the real flows on the memory adapter.
 */
export interface AuthDeps {
  database?: Database;
  links?: LinkStore;
  fetch?: typeof fetch;
  /** Tests turn this off; the limiter is per-isolate memory and shared across test cases. */
  rateLimit?: boolean;
}

export function createAuth(env: Env, deps: AuthDeps = {}) {
  const database = deps.database ?? neonDatabase(env);
  const links = deps.links ?? neonLinkStore(env);
  const fetchImpl = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const domain = (env.COOKIE_DOMAIN ?? "").replace(/^\./, "");
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : undefined;

  return betterAuth({
    appName: "LifeSmart",
    baseURL: env.ACCOUNTS_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database,
    trustedOrigins: betterAuthTrustedOrigins(env),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 8,
      // Email verification needs a mail sender (Resend); tracked in the ADR rollout.
      requireEmailVerification: false,
    },
    ...(google ? { socialProviders: google } : {}),
    account: {
      accountLinking: { enabled: true, trustedProviders: ["google"] },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // refresh expiry at most daily
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    advanced: {
      cookiePrefix: cookiePrefix(env),
      useSecureCookies: env.ACCOUNTS_URL.startsWith("https://"),
      // Explicit, so the CSRF/origin check also runs under NODE_ENV=test.
      disableOriginCheck: false,
      ...(domain ? { crossSubDomainCookies: { enabled: true, domain } } : {}),
    },
    rateLimit: { enabled: deps.rateLimit ?? true, window: 60, max: 30 },
    hooks: { before: legacyMigrationHook(env, links, fetchImpl) },
  });
}

export type Auth = ReturnType<typeof createAuth>;

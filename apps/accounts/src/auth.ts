import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { jwt } from "better-auth/plugins";
import { oauthProvider } from "@better-auth/oauth-provider";
import type { Env } from "./env";
import type { LinkStore } from "./links";
import { neonLinkStore } from "./links";
import { legacyMigrationHook } from "./migration";
import { hashClientSecret } from "./oidc";
import { oidcSchema } from "./oidcSchema";
import { betterAuthTrustedOrigins } from "./origins";
import { schema } from "./schema";

export type Database = NonNullable<BetterAuthOptions["database"]>;

/** OIDC provider (for apps on other domains, e.g. Buzzer on lifesmart.live). Off unless "true". */
export function oidcEnabled(env: Env): boolean {
  return env.OIDC_PROVIDER_ENABLED?.trim().toLowerCase() === "true";
}

export function cookiePrefix(env: Env): string {
  return env.COOKIE_PREFIX?.trim() || "lifesmart";
}

/** Better Auth database adapter for Neon (HTTP driver: no connection to open or close). */
export function neonDatabase(env: Env): Database {
  const all = { ...schema, ...oidcSchema };
  const db = drizzle(neon(env.DATABASE_URL), { schema: all });
  return drizzleAdapter(db, { provider: "pg", schema: all });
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
  const oidc = oidcEnabled(env);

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
    // OIDC provider: clients are first-party apps registered with scripts/oidc-client.mjs
    // (skip_consent). The JWT plugin signs ID tokens; its /token route is disabled so the
    // browser never gets a session JWT signed with the same key.
    ...(oidc
      ? {
          disabledPaths: ["/token"],
          plugins: [
            jwt({ disableSettingJwtHeader: true }),
            oauthProvider({
              loginPage: "/sign-in",
              consentPage: "/consent",
              scopes: ["openid", "profile", "email", "offline_access"],
              storeClientSecret: { hash: hashClientSecret },
              allowDynamicClientRegistration: false,
              // Standard claims in the ID token too, so clients that read only the ID token
              // (e.g. Better Auth genericOAuth) get the email without a UserInfo call.
              customIdTokenClaims: ({ user, scopes }) => ({
                ...(scopes.includes("email")
                  ? { email: user.email, email_verified: user.emailVerified }
                  : {}),
                ...(scopes.includes("profile")
                  ? { name: user.name, picture: user.image ?? undefined }
                  : {}),
              }),
            }),
          ],
        }
      : {}),
  });
}

export type Auth = ReturnType<typeof createAuth>;

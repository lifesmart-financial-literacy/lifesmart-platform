import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";

import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { admin, jwt, twoFactor } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { APIError } from "better-auth/api";
import { oauthProvider } from "@better-auth/oauth-provider";
import type { AccessStore } from "./access";
import { INVITE_HEADER, neonAccessStore, normalizeEmail, signupDecision } from "./access";
import type { Env } from "./env";
import type { AnalyticsStore } from "./first-party-analytics";
import { authMethodFromPath, recordFirstParty } from "./first-party-analytics";
import type { LinkStore } from "./links";
import { neonLinkStore } from "./links";
import { legacyMigrationHook } from "./migration";
import type { MfaStore } from "./mfa";
import type { AuthContext } from "./mfa";
import {
  amrForPath,
  authContextClaims,
  neonMfaStore,
  resolveMfa,
  withholdWhenBlocked,
} from "./mfa";
import { mfaPlugin } from "./mfa-plugin";
import { emailEnabled, sendAndLogMail } from "./email";
import { afterInvitedSignup, maybeSendInviteReminders } from "./onboarding-flow";
import { hashClientSecret } from "./oidc";
import { oidcSchema } from "./oidcSchema";
import { betterAuthTrustedOrigins } from "./origins";
import { LIFESMART_PROFILE_CLAIM } from "./profile";
import { identityClaims } from "./rbac";
import { pictureForUser, toLifeSmartProfileClaim } from "./staff";
import { schema } from "./schema";
import {
  finishNewSession,
  MEMBER_SESSION_EXPIRES_SEC,
  type SessionAdapter,
  type StoredSession,
} from "./sessions";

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
  access?: AccessStore;
  analytics?: AnalyticsStore;
  mfa?: MfaStore;
  fetch?: typeof fetch;
  /** Tests turn this off; the limiter is per-isolate memory and shared across test cases. */
  rateLimit?: boolean;
}

export function createAuth(env: Env, deps: AuthDeps = {}) {
  const database = deps.database ?? neonDatabase(env);
  const links = deps.links ?? neonLinkStore(env);
  const access = deps.access ?? neonAccessStore(env);
  const analytics = deps.analytics;
  const mfa = deps.mfa ?? neonMfaStore(env);
  const fetchImpl = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const domain = (env.COOKIE_DOMAIN ?? "").replace(/^\./, "");
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : undefined;
  const oidc = oidcEnabled(env);
  // Roles and disabled ("banned") accounts. Its HTTP endpoints are blocked in app.ts; the
  // admin area calls auth.api.* server-side so every action is checked and audit-logged.
  const adminPlugin = admin({
    defaultRole: "user",
    adminRoles: ["admin"],
    bannedUserMessage:
      "This LifeSmart account has been disabled. Contact LifeSmart if you think this is a mistake.",
  });
  // Two-step sign-in (authenticator app + backup codes) and passkeys. The RP id is this
  // Worker's host, so a passkey made on staging never works on production. No "remember this
  // device" (mfaPlugin strips it), and no OTP-by-email/SMS: only TOTP and backup codes.
  const accountsOrigin = new URL(env.ACCOUNTS_URL);
  const twoFactorPlugin = twoFactor({
    issuer: "LifeSmart",
    totpOptions: { digits: 6, period: 30 },
    backupCodeOptions: { amount: 10, length: 10 },
  });
  const passkeyPlugin = passkey({
    rpID: accountsOrigin.hostname,
    rpName: "LifeSmart",
    origin: accountsOrigin.origin,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  const strongAuthPlugin = mfaPlugin({
    access,
    legacyAdmin: (user) => user.role === "admin",
  });
  const mail = emailEnabled(env);
  /**
   * Authentication context for tokens. Better Auth's OIDC provider owns the reserved `acr`
   * and `amr` ID token claims (it strips them from custom claims and sets acr "0"), so the
   * same facts travel under a LifeSmart name instead: lifesmart_auth { amr, acr, mfa }.
   */
  // The instance does not exist yet while these helpers are defined; they run per request.
  const authContext = async (): Promise<AuthContext> => (await instance.$context) as AuthContext;
  const authClaim = async (userId: string) => {
    const latest = await mfa.latestAuth(userId);
    return { lifesmart_auth: authContextClaims(latest?.amr) };
  };
  const profileClaims = async (
    user: { id: string; name: string; email?: string; image?: string | null },
    legacyAdmin?: boolean,
  ) => {
    if (user.email) await access.applyAccessDefaults(user.id, user.email);
    const profile = await access.getStaffProfile(user.id);
    const rawEffective = await access.effectivePermissions(user.id, {
      email: user.email,
      legacyAdmin,
    });
    // A required account past its grace period with no second step gets no roles or
    // permissions in tokens until it enrols (it can still sign in and open /security).
    const mfaStatus = await resolveMfa({ ctx: await authContext(), mfa }, user.id, rawEffective);
    const effective = withholdWhenBlocked(rawEffective, mfaStatus);
    const lifesmart_profile = toLifeSmartProfileClaim({
      name: user.name,
      email: user.email,
      image: user.image,
      profile,
    });
    if (effective.organisationName) lifesmart_profile.organisation = effective.organisationName;
    lifesmart_profile.principal = effective.principal;
    if (effective.principal === "external" && effective.org) {
      lifesmart_profile.org_id = effective.org.id;
      lifesmart_profile.org_role = effective.org.role;
      lifesmart_profile.entitlements = effective.entitlements;
    }
    return {
      ...(profile.jobTitle ? { job_title: profile.jobTitle } : {}),
      ...(profile.employeeType ? { employee_type: profile.employeeType } : {}),
      ...(profile.timezone ? { zoneinfo: profile.timezone } : {}),
      [LIFESMART_PROFILE_CLAIM]: lifesmart_profile,
      // Owners get `*` plus every current key so consumers that understand the
      // wildcard cover future permissions, and ones that only check concrete keys still work.
      // External accounts receive tenant keys only (no `*`).
      permissions: effective.permissionsClaim ?? effective.permissions,
      roles: effective.roles.map((r) => r.id),
      ...(effective.accessLevel ? { access_level: effective.accessLevel } : {}),
      ...identityClaims(effective),
      ...(await authClaim(user.id)),
    };
  };

  const instance = betterAuth({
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
      // Verification is sent (when email is on) but not required to sign in, so existing
      // Home users keep signing in exactly as before. Apps that need a proven email (Buzzer,
      // Firebase email matching) check emailVerified / the email_verified claim.
      requireEmailVerification: false,
      ...(mail
        ? {
            resetPasswordTokenExpiresIn: 60 * 60,
            revokeSessionsOnPasswordReset: true,
            sendResetPassword: async ({ user, url }) => {
              await sendAndLogMail(
                env,
                {
                  to: user.email,
                  subject: "Reset your LifeSmart password",
                  heading: "Reset your password",
                  body: "Someone asked to reset the password for your LifeSmart account. The link works for one hour.",
                  action: { label: "Choose a new password", url },
                  template: "password_reset",
                },
                fetchImpl,
                access,
                { userId: user.id },
              );
            },
          }
        : {}),
    },
    ...(mail
      ? {
          emailVerification: {
            sendOnSignUp: true,
            autoSignInAfterVerification: true,
            expiresIn: 60 * 60 * 24,
            sendVerificationEmail: async ({ user, url }, request) => {
              // Invited sign-ups are confirmed by the invite link already: no second email.
              // (Change-email links also arrive here with a verified user, so check the route.)
              if (user.emailVerified && request?.url.includes("/sign-up/email")) return;
              await sendAndLogMail(
                env,
                {
                  to: user.email,
                  subject: "Confirm your LifeSmart email",
                  heading: "Confirm your email",
                  body: "Confirm this is your email address so you can use your LifeSmart account across every LifeSmart tool.",
                  action: { label: "Confirm email", url },
                  template: "verification",
                },
                fetchImpl,
                access,
                { userId: user.id },
              );
            },
          },
        }
      : {}),
    ...(google ? { socialProviders: google } : {}),
    user: {
      // New address must be confirmed (link sent to it) before it replaces the old one.
      changeEmail: { enabled: mail },
      deleteUser: { enabled: true },
    },
    // Errors from Google sign-in etc. land on our friendly page (/error?error=CODE).
    onAPIError: { errorURL: new URL("/error", env.ACCOUNTS_URL).toString() },
    databaseHooks: {
      user: {
        create: {
          // Restricted sign-up: the one place every new account passes through.
          before: async (user, ctx) => {
            const headers = ctx?.headers ?? ctx?.request?.headers;
            const decision = await signupDecision(access, env, {
              email: user.email,
              path: ctx?.path,
              inviteToken: headers?.get(INVITE_HEADER) ?? null,
            });
            if (!decision.ok) {
              throw new APIError("FORBIDDEN", {
                code: decision.code,
                message:
                  decision.code === "INVITE_INVALID"
                    ? "This invitation link has expired or was already used."
                    : "LifeSmart accounts are by invitation only.",
              });
            }
            return decision.emailVerified
              ? { data: { ...user, emailVerified: true } }
              : { data: user };
          },
          after: async (user, ctx) => {
            const accepted = await access.acceptInvites(normalizeEmail(user.email), user.id);
            await access.acceptInvites(normalizeEmail(user.email), user.id);
            await access.applyAccessDefaults(user.id, normalizeEmail(user.email));
            await access.provisionDomainOrganisation(user.id, normalizeEmail(user.email));
            await access.audit({
              actorId: user.id,
              actorEmail: user.email,
              action: "account.created",
              target: user.id,
              detail: { via: ctx?.path ?? "unknown" },
            });
            if (accepted.length) {
              void afterInvitedSignup(env, access, fetchImpl, {
                userId: user.id,
                email: user.email,
                name: user.name ?? null,
                acceptedInviteIds: accepted.map((a) => a.id),
              });
            }
            if (analytics) {
              const method = authMethodFromPath(ctx?.path) ?? "password";
              await recordFirstParty(analytics, "sign_up", { method });
            }
          },
        },
      },
      session: {
        create: {
          after: async (session, ctx) => {
            const userId = (session as { userId?: string }).userId;
            if (userId) await access.acceptExternalInvites(userId);
            const path = ctx?.path ?? "";
            // How this session proved who it is (for amr/acr). Failing to record it must
            // never block a sign-in: an unrecorded session simply counts as basic.
            const amr = amrForPath(path);
            const sessionId = (session as { id?: string }).id;
            if (userId && sessionId && amr) {
              try {
                await mfa.recordSessionAuth(sessionId, userId, amr);
              } catch (error) {
                console.error("session auth record failed", {
                  message: error instanceof Error ? error.message : "unknown",
                });
              }
            }
            if (userId && sessionId) {
              try {
                const user = await ctx?.context.internalAdapter.findUserById(userId);
                if (user?.email) {
                  const effective = await access.effectivePermissions(userId, {
                    email: user.email,
                    legacyAdmin: (user as { role?: string }).role === "admin",
                  });
                  await finishNewSession({
                    env,
                    access,
                    fetchImpl,
                    adapter: ctx?.context.adapter as SessionAdapter,
                    session: session as StoredSession & { userId: string },
                    user: {
                      id: user.id,
                      email: user.email,
                      name: user.name,
                      role: (user as { role?: string | null }).role,
                    },
                    permissions: effective.permissionsClaim ?? effective.permissions,
                    path,
                    request: ctx?.request ?? null,
                    headers: ctx?.headers ?? ctx?.request?.headers ?? null,
                  });
                }
              } catch (error) {
                console.error("session enrichment failed", {
                  message: error instanceof Error ? error.message : "unknown",
                });
              }
            }
            // Opportunistic invite reminders on sign-in (not on the sign-up session).
            if (!path.includes("sign-up")) {
              void maybeSendInviteReminders(env, access, fetchImpl);
            }
            if (!analytics) return;
            // Sign-up also creates a session; skip so we do not double-count as login.
            if (path.includes("sign-up")) return;
            const method = authMethodFromPath(path);
            if (!method) return;
            await recordFirstParty(analytics, "login", { method });
          },
        },
      },
    },
    account: {
      accountLinking: { enabled: true, trustedProviders: ["google"] },
    },
    session: {
      expiresIn: MEMBER_SESSION_EXPIRES_SEC,
      updateAge: 60 * 15,
      additionalFields: {
        city: { type: "string", required: false, input: false },
        country: { type: "string", required: false, input: false },
      },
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
            adminPlugin,
            twoFactorPlugin,
            passkeyPlugin,
            strongAuthPlugin,
            jwt({ disableSettingJwtHeader: true }),
            oauthProvider({
              loginPage: "/sign-in",
              consentPage: "/consent",
              scopes: ["openid", "profile", "email", "offline_access", "permissions"],
              storeClientSecret: { hash: hashClientSecret },
              allowDynamicClientRegistration: false,
              // Standard claims in the ID token too, so clients that read only the ID token
              // (e.g. Better Auth genericOAuth) get the email without a UserInfo call.
              customIdTokenClaims: async ({ user, scopes }) => ({
                ...(scopes.includes("email")
                  ? { email: user.email, email_verified: user.emailVerified }
                  : {}),
                ...(scopes.includes("profile")
                  ? {
                      name: user.name,
                      picture: pictureForUser({
                        image: user.image,
                        name: user.name,
                        email: user.email,
                      }),
                      ...(await profileClaims(
                        {
                          id: user.id,
                          name: user.name,
                          email: user.email,
                          image: user.image,
                        },
                        (user as { role?: string }).role === "admin",
                      )),
                    }
                  : scopes.includes("permissions")
                    ? {
                        permissions: (
                          await profileClaims(
                            {
                              id: user.id,
                              name: user.name,
                              email: user.email,
                              image: user.image,
                            },
                            (user as { role?: string }).role === "admin",
                          )
                        ).permissions,
                      }
                    : {}),
              }),
              customUserInfoClaims: async ({ user, scopes }) => ({
                ...(scopes.includes("profile")
                  ? {
                      name: user.name,
                      picture: pictureForUser({
                        image: user.image,
                        name: user.name,
                        email: user.email,
                      }),
                    }
                  : {}),
                ...(scopes.includes("profile") || scopes.includes("permissions")
                  ? await profileClaims(
                      {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        image: user.image,
                      },
                      (user as { role?: string }).role === "admin",
                    )
                  : {}),
              }),
            }),
          ],
        }
      : { plugins: [adminPlugin, twoFactorPlugin, passkeyPlugin, strongAuthPlugin] }),
  });
  return instance;
}

export type Auth = ReturnType<typeof createAuth>;

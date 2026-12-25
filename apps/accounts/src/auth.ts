import { rememberingClient } from "./read-once";
import { SIGNING_KEY_DAYS, versionedSecrets } from "./secrets";
import { wordedMail } from "./email-wording";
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
import { attemptsPlugin } from "./account/attempts";
import { accountPlugin } from "./account/plugin";
import { prepareToErase, whyNotErase } from "./governance/erase";
import type { EventDeps } from "./account/events";
import { recordEvent } from "./account/events";
import { LISTED_PATH, sessionPlugin } from "./account/session-plugin";
import type { Sql } from "./db";
import { connect } from "./db";
import { emailEnabled, sendAndLogMail } from "./email";
import { TRUST_DAYS } from "./mfa";
import { background, errorFields, log } from "./observability";
import { afterInvitedSignup } from "./onboarding-flow";
import { isSsoPath, organisationSignIn, SSO_DISABLED_PATHS } from "./orgs/connections";
import { directoryKnows } from "./orgs/directory";
import { type SignInWay, whyNotSignIn } from "./orgs/security";
import { AGREED_HEADER, acceptPolicies } from "./governance/policies";
import { noteEmergencySignIn } from "./governance/reviews";
import { clientIp } from "./rate-limit";
import { hashClientSecret, verifyClientSecret } from "./oidc";
import { maintenanceMessage } from "./platform";
import { oidcSchema } from "./oidcSchema";
import { betterAuthTrustedOrigins } from "./origins";
import { PASSWORD_MAX, PASSWORD_MIN, passwordPlugin } from "./passwords";
import { LIFESMART_PROFILE_CLAIM } from "./profile";
import { identityClaims } from "./rbac";
import { canOpenAccountsAdmin } from "./rbac";
import { pictureForUser, toLifeSmartProfileClaim } from "./staff";
import { schema } from "./schema";
import {
  finishNewSession,
  MEMBER_SESSION_EXPIRES_SEC,
  type SessionStore,
  type StoredSession,
} from "./sessions";

export type Database = NonNullable<BetterAuthOptions["database"]>;

/** OIDC provider (for apps on other domains, e.g. Buzzer on lifesmart.live). Off unless "true". */
export function oidcEnabled(env: Env): boolean {
  return env.OIDC_PROVIDER_ENABLED?.trim().toLowerCase() === "true";
}

function signInWay(path: string): SignInWay | null {
  if (isSsoPath(path)) return "sso";
  const amr = amrForPath(path);
  if (amr?.includes("hwk")) return "passkey";
  if (amr?.includes("fed")) return "google";
  return amr?.includes("pwd") ? "password" : null;
}

export function cookiePrefix(env: Env): string {
  return env.COOKIE_PREFIX?.trim() || "lifesmart";
}

/** Better Auth database adapter for Neon (HTTP driver: no connection to open or close). */
export function neonDatabase(env: Env): Database {
  const all = { ...schema, ...oidcSchema };
  const db = drizzle(rememberingClient(neon(env.DATABASE_URL)), { schema: all });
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
  sql?: Sql;
  fetch?: typeof fetch;
  /** Tests turn this off; the limiter is per-isolate memory and shared across test cases. */
  rateLimit?: boolean;
}

const headersOf = (ctx?: { headers?: Headers; request?: Request } | null) =>
  ctx?.headers ?? ctx?.request?.headers;

export function createAuth(env: Env, deps: AuthDeps = {}) {
  const database = deps.database ?? neonDatabase(env);
  const links = deps.links ?? neonLinkStore(env);
  const access = deps.access ?? neonAccessStore(env);
  const analytics = deps.analytics;
  const mfa = deps.mfa ?? neonMfaStore(env);
  const fetchImpl = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const sql = deps.sql ?? connect(env);
  const orgSignIn = organisationSignIn({ env, sql, access });
  const events: EventDeps = { env, sql, access, fetch: fetchImpl };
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
    // People who only use Google or a passkey can have an authenticator app too. The step-up
    // check in account/plugin.ts stands in for the password they do not have.
    allowPasswordless: true,
    trustDeviceMaxAge: 60 * 60 * 24 * TRUST_DAYS,
    totpOptions: { digits: 6, period: 30 },
    backupCodeOptions: { amount: 10, length: 10 },
  });
  const passkeyPlugin = passkey({
    rpID: accountsOrigin.hostname,
    rpName: "LifeSmart",
    origin: accountsOrigin.origin,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  const strongAuthPlugin = mfaPlugin({ access });
  const activityPlugin = accountPlugin(events);
  const attempts = attemptsPlugin(events);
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
  const profileClaims = async (user: {
    id: string;
    name: string;
    email?: string;
    image?: string | null;
  }) => {
    if (user.email) await access.applyAccessDefaults(user.id, user.email);
    const profile = await access.getStaffProfile(user.id);
    const rawEffective = await access.effectivePermissions(user.id, {
      email: user.email,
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
    secrets: versionedSecrets(env) ?? undefined,
    database,
    trustedOrigins: betterAuthTrustedOrigins(env),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      // Verification is sent (when email is on) but not required to sign in, so existing
      // Home users keep signing in exactly as before. Apps that need a proven email (Buzzer,
      // Firebase email matching) check emailVerified / the email_verified claim.
      requireEmailVerification: false,
      onPasswordReset: async ({ user }, request) =>
        recordEvent(events, user, "password_reset", { headers: request?.headers }),
      ...(mail
        ? {
            resetPasswordTokenExpiresIn: 60 * 60,
            revokeSessionsOnPasswordReset: true,
            sendResetPassword: async ({ user, url }) => {
              await sendAndLogMail(
                env,
                wordedMail("password_reset", { to: user.email, url }),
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
            afterEmailVerification: async (user) => {
              await access.provisionDomainOrganisation(user.id, normalizeEmail(user.email), true);
            },
            sendVerificationEmail: async ({ user, url }, request) => {
              // Invited sign-ups are confirmed by the invite link already: no second email.
              // (Change-email links also arrive here with a verified user, so check the route.)
              if (user.emailVerified && request?.url.includes("/sign-up/email")) return;
              await sendAndLogMail(
                env,
                wordedMail("verification", { to: user.email, url }),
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
      // Email changes go through account/email-change.ts, which also warns the old address.
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          const person = { ...user, role: (user as { role?: string }).role };
          const no = await whyNotErase(access, sql, person);
          if (no) throw new APIError("CONFLICT", no);
          const deps = { auth: instance, access, sql, env, fetch: fetchImpl };
          await prepareToErase(deps, person, person.email);
        },
        afterDelete: async (user) =>
          access.audit({
            actorId: user.id,
            // The entry outlives the account, so it does not hold the address.
            actorEmail: null,
            action: "account.deleted",
            target: user.id,
            detail: null,
          }),
      },
      // Better Auth asks before a provider creates, links or signs in to an account.
      validateUserInfo: async ({ user, source }) => {
        if (!source.sso) return;
        const no = await orgSignIn.whyNot(source.sso.providerId, String(user.email ?? ""));
        if (no) return { error: no.code, errorDescription: no.message };
      },
    },
    // Errors from Google sign-in etc. land on our friendly page (/error?error=CODE).
    onAPIError: { errorURL: new URL("/error", env.ACCOUNTS_URL).toString() },
    databaseHooks: {
      user: {
        create: {
          // Restricted sign-up: the one place every new account passes through.
          before: async (user, ctx) => {
            const headers = ctx?.headers ?? ctx?.request?.headers;
            // validateUserInfo has already said yes: the domain is theirs and proven.
            if (isSsoPath(ctx?.path)) return { data: { ...user, emailVerified: true } };
            // Their organisation's directory put them here.
            if (await directoryKnows(sql, user.email)) return { data: user };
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
            // Made for an organisation's list, which says itself what they get (orgs/directory.ts).
            // Only the essentials, because one sync can make many of these.
            if (ctx?.path === LISTED_PATH) {
              await access.orgs.setPrincipal(user.id, "external");
              return;
            }
            const accepted = await access.acceptInvites(normalizeEmail(user.email), user.id);
            await access.applyAccessDefaults(user.id, normalizeEmail(user.email));
            await access.provisionDomainOrganisation(
              user.id,
              normalizeEmail(user.email),
              // With no email set up nobody could ever confirm, so it cannot be asked for.
              Boolean(user.emailVerified) || !emailEnabled(env),
            );
            if (headersOf(ctx)?.get(AGREED_HEADER)) {
              await acceptPolicies(events.sql, user, ["privacy", "terms"], "sign-up").catch(
                // They are simply asked on their first visit instead.
                (error) => log("error", "policy_acceptance_failed", errorFields(error)),
              );
            }
            await access.audit({
              actorId: user.id,
              actorEmail: user.email,
              action: "account.created",
              target: user.id,
              detail: { via: ctx?.path ?? "unknown" },
            });
            if (accepted.length) {
              background(
                "welcome-email",
                afterInvitedSignup(env, access, fetchImpl, {
                  userId: user.id,
                  email: user.email,
                  name: user.name ?? null,
                  acceptedInviteIds: accepted.map((a) => a.id),
                }),
              );
            }
            if (analytics) {
              const method = authMethodFromPath(ctx?.path) ?? "password";
              await recordFirstParty(analytics, "sign_up", { method });
            }
          },
        },
      },
      account: {
        create: {
          after: async (row, ctx) => {
            if (row.providerId !== "google") return;
            const user = await ctx?.context.internalAdapter.findUserById(row.userId);
            // Signing up with Google creates both at once; only linking later is news.
            if (!user || Date.now() - new Date(user.createdAt).getTime() < 60_000) return;
            await recordEvent(events, user, "google_linked", {
              headers: ctx?.headers ?? ctx?.request?.headers ?? null,
            });
          },
        },
      },
      session: {
        create: {
          // Organisation rules and maintenance mode. Every way in ends here.
          before: async (session, ctx) => {
            const userId = (session as { userId?: string }).userId;
            if (!userId) return;
            const path = ctx?.path ?? "";
            // Joining comes first: the rules start with the next sign-in.
            if (!path.includes("sign-up")) {
              const { rules } = await access.orgs.resolve(userId);
              const refusal =
                rules &&
                whyNotSignIn(rules, {
                  way: signInWay(path),
                  ip: clientIp(ctx?.headers ?? ctx?.request?.headers ?? new Headers()),
                });
              if (refusal) throw new APIError("FORBIDDEN", { code: "ORG_RULES", message: refusal });
            }
            const message = await maintenanceMessage(events.sql);
            if (!message) return;
            const user = await ctx?.context.internalAdapter.findUserById(userId);
            const effective = await access.effectivePermissions(userId, {
              email: user?.email ?? "",
            });
            if (canOpenAccountsAdmin(effective.permissions)) return;
            throw new APIError("SERVICE_UNAVAILABLE", { code: "MAINTENANCE", message });
          },
          after: async (session, ctx) => {
            const userId = (session as { userId?: string }).userId;
            const headers = ctx?.headers ?? ctx?.request?.headers;
            const lastOrg = /(?:^|;\s*)ls_org=([\w-]{1,64})/.exec(
              headers?.get("cookie") ?? "",
            )?.[1];
            const newId = (session as { id?: string }).id;
            if (userId && newId && lastOrg) {
              // Someone in two organisations comes back to the one this browser used last.
              await access.orgs.setActive(userId, lastOrg, newId).catch(() => undefined);
            }
            const path = ctx?.path ?? "";
            // How this session proved who it is (for amr/acr). Failing to record it must
            // never block a sign-in: an unrecorded session simply counts as basic.
            const amr = amrForPath(path);
            const sessionId = (session as { id?: string }).id;
            if (userId && sessionId && amr) {
              try {
                await mfa.recordSessionAuth(sessionId, userId, amr);
              } catch (error) {
                log("error", "session_auth_record_failed", errorFields(error));
              }
            }
            if (userId && sessionId) {
              try {
                const user = await ctx?.context.internalAdapter.findUserById(userId);
                if (user?.email) {
                  const ip = clientIp(headersOf(ctx) ?? new Headers());
                  background("emergency", noteEmergencySignIn(events, user, { ip }));
                  const effective = await access.effectivePermissions(userId, {
                    email: user.email,
                  });
                  const { newDevice } = await finishNewSession({
                    env,
                    access,
                    fetchImpl,
                    adapter: ctx?.context.adapter as SessionStore,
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
                  if (!path.includes("sign-up")) {
                    await recordEvent(events, user, newDevice ? "sign_in_new_device" : "sign_in", {
                      headers: ctx?.headers ?? ctx?.request?.headers ?? null,
                      sessionId,
                    });
                  }
                }
              } catch (error) {
                log("error", "session_enrichment_failed", errorFields(error));
              }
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
      // Linking and unlinking have their own step-up rule, for every session age.
      accountLinking: { enabled: true, trustedProviders: ["google"] },
    },
    session: {
      expiresIn: MEMBER_SESSION_EXPIRES_SEC,
      updateAge: 60 * 15,
      // Replaced by step-up (account/step-up.ts), which knows about passkeys and codes.
      freshAge: 0,
      additionalFields: {
        city: { type: "string", required: false, input: false },
        country: { type: "string", required: false, input: false },
        deviceName: { type: "string", required: false, input: false },
      },
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    advanced: {
      cookiePrefix: cookiePrefix(env),
      useSecureCookies: env.ACCOUNTS_URL.startsWith("https://"),
      // Explicit, so the CSRF/origin check also runs under NODE_ENV=test.
      disableOriginCheck: false,
      // Lets sign-out answer before every connected app has been told.
      backgroundTasks: { handler: (work) => background("auth", work) },
      ...(domain ? { crossSubDomainCookies: { enabled: true, domain } } : {}),
    },
    rateLimit: { enabled: deps.rateLimit ?? true, window: 60, max: 30 },
    hooks: { before: legacyMigrationHook(env, links, fetchImpl) },
    // OIDC provider: clients are first-party apps registered with scripts/oidc-client.mjs
    // (skip_consent). The JWT plugin signs ID tokens; its /token route is disabled so the
    // browser never gets a session JWT signed with the same key.
    ...(oidc
      ? {
          disabledPaths: ["/token", ...SSO_DISABLED_PATHS],
          plugins: [
            adminPlugin,
            twoFactorPlugin,
            passkeyPlugin,
            strongAuthPlugin,
            activityPlugin,
            sessionPlugin,
            attempts,
            passwordPlugin(fetchImpl, access),
            ...orgSignIn.plugins,
            jwt({
              disableSettingJwtHeader: true,
              jwks: { rotationInterval: SIGNING_KEY_DAYS * 86_400, gracePeriod: 30 * 86_400 },
            }),
            oauthProvider({
              loginPage: "/sign-in",
              consentPage: "/consent",
              scopes: ["openid", "profile", "email", "offline_access", "permissions"],
              storeClientSecret: { hash: hashClientSecret, verify: verifyClientSecret },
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
                      ...(await profileClaims({
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        image: user.image,
                      })),
                    }
                  : scopes.includes("permissions")
                    ? {
                        permissions: (
                          await profileClaims({
                            id: user.id,
                            name: user.name,
                            email: user.email,
                            image: user.image,
                          })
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
                  ? await profileClaims({
                      id: user.id,
                      name: user.name,
                      email: user.email,
                      image: user.image,
                    })
                  : {}),
              }),
            }),
          ],
        }
      : {
          disabledPaths: SSO_DISABLED_PATHS,
          plugins: [
            adminPlugin,
            twoFactorPlugin,
            passkeyPlugin,
            strongAuthPlugin,
            activityPlugin,
            sessionPlugin,
            attempts,
            passwordPlugin(fetchImpl, access),
            ...orgSignIn.plugins,
          ],
        }),
  });
  return instance;
}

export type Auth = ReturnType<typeof createAuth>;

import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { secureHeaders } from "hono/secure-headers";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import type { Auth } from "./auth";
import { createAuth, oidcEnabled } from "./auth";
import {
  accessRequestMail,
  inviteRequestMail,
  emailEnabled,
  shouldUpdateEmailStatus,
  statusFromResendEvent,
  verifyResendWebhook,
  sendAndLogMail,
} from "./email";
import type { Sql } from "./db";
import { connect } from "./db";
import type { Env } from "./env";
import { checkHealth } from "./health";
import {
  background,
  currentRequestId,
  errorFields,
  log,
  reportError,
  requestIdFrom,
  withRequestContext,
} from "./observability";
import { clientIp, edgeAllows, hitRateLimit, RATE_LIMITS } from "./rate-limit";
import {
  createCustomToken,
  createFirebaseUser,
  lookupUidByEmail,
  setCustomUserClaims,
  serviceAccounts,
} from "./firebase/serviceAccount";
import type { LinkStore } from "./links";
import { neonLinkStore } from "./links";
import { isTrustedOrigin, safeRedirect } from "./origins";
import type { AccessStore } from "./access";
import { hashInviteToken, inviteForToken, isEmail, neonAccessStore, signupMode } from "./access";
import { isAdmin, registerAdminRoutes, sessionUser } from "./admin";
import { canOpenAccountsAdmin, hasKey, identityClaims } from "./rbac";
import { isOrgRuleError } from "./orgs";
import {
  loadPublicProfile,
  markOnboardingProfileDone,
  parseProfilePatch,
  persistProfilePatch,
  resolveProfileUser,
  storeAvatarInR2,
} from "./profile";
import {
  appNameFor,
  audienceFromIdentity,
  buildLauncherApps,
  consentAppFor,
  isStagingAccountsUrl,
  type OrgEntitlementSnapshot,
} from "./apps";
import { ACCOUNT_JS, ADMIN_JS, ADMIN_PAGE_SCRIPTS, ANALYTICS_BOOT_JS } from "./client";
import { listConnectedApps, revokeConnectedApp } from "./connected-apps";
import {
  deleteSessionById,
  listUserSessions,
  sessionAdapter,
  sessionLifetimeCopy,
  sessionPolicy,
  sweepIdleSessions,
  toPublicSession,
  usesAdminSessionPolicy,
  verifyNotMeToken,
} from "./sessions";
import { LIFESMART_ANALYTICS_JS } from "./analytics-vendor";
import {
  neonAnalyticsStore,
  normalizeGa4Id,
  parseFirstPartyEvent,
  recordFirstParty,
  type AnalyticsStore,
} from "./first-party-analytics";
import { fontBytes } from "./fonts";
import { brandAsset, webManifest } from "./brand-assets";
import type { AuthErrorCopy } from "./error-copy";
import { errorCopy } from "./error-copy";
import { CLIENT_ASSETS } from "./generated/client";
import type { Kind, PageOptions } from "./old-pages";
import { page } from "./old-pages";
import * as authPages from "./pages/auth";
import { toHtml } from "./ui/document";
import { adminPageScripts } from "./admin-pages";
import { neonAnalyticsQuery, registerAnalyticsApi, type AnalyticsQuery } from "./analytics-api";
import { introspectKey, neonKeyStore, verifyIntrospectCaller, type KeyStore } from "./keys";
import {
  authContextClaims,
  neonMfaStore,
  resolveMfa,
  withholdWhenBlocked,
  type MfaStatus,
  type MfaStore,
} from "./mfa";
import { isTotpUri, totpQrSvg } from "./qr";

export interface Deps {
  auth: (env: Env) => Auth;
  links: (env: Env) => LinkStore;
  access: (env: Env) => AccessStore;
  /** First-party product event store (GA4 companion / Neon analytics_event). */
  analytics: (env: Env) => AnalyticsStore;
  /** Aggregate Analytics API v1 query surface. */
  analyticsQuery: (env: Env) => AnalyticsQuery;
  keys: (env: Env) => KeyStore;
  /** Strong sign-in policy state (grace start, how each session signed in). */
  mfa: (env: Env) => MfaStore;
  /** Raw database access for features without a store of their own. */
  sql: (env: Env) => Sql;
  fetch: typeof fetch;
}

const defaultDeps: Deps = {
  auth: (env) => createAuth(env, { analytics: neonAnalyticsStore(env), mfa: neonMfaStore(env) }),
  links: (env) => neonLinkStore(env),
  access: (env) => neonAccessStore(env),
  analytics: (env) => neonAnalyticsStore(env),
  analyticsQuery: (env) => neonAnalyticsQuery(env),
  keys: (env) => neonKeyStore(env),
  mfa: (env) => neonMfaStore(env),
  sql: (env) => connect(env),
  fetch: (...args) => fetch(...args),
};

function analyticsIds(env: Env) {
  return {
    ga4: normalizeGa4Id(env.GA_MEASUREMENT_ID) ?? "",
    cfBeacon: (env.CF_BEACON_TOKEN ?? "")
      .trim()
      .toLowerCase()
      .match(/^[a-f0-9]{32}$/)
      ? (env.CF_BEACON_TOKEN ?? "").trim().toLowerCase()
      : "",
  };
}
// Sign-in, sign-up, sign-out and Google all go through Better Auth under /api/auth/*
// (rate limited). Legacy Firebase users are migrated by a hook there; see migration.ts.

type AppEnv = { Bindings: Env };

/** Session shape returned by GET /api/session (and mirrored in @lifesmart-financial-literacy/auth-client). */
export interface SessionResponse {
  authenticated: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    image: string | null;
    emailVerified: boolean;
  } | null;
  expiresAt: string | null;
  /** Effective SSO permissions; present when authenticated. */
  permissions?: string[];
  roles?: { id: string; name: string }[];
  principal?: "employee" | "external";
  org?: Record<string, unknown> | null;
  entitlements?: string[];
  /** Strong sign-in policy for this person (ENG-35). */
  mfa?: MfaStatus;
  /** How this session signed in: amr values, an acr and whether it was multi-factor. */
  auth?: { amr: string[]; acr: string; mfa: boolean };
  organisations?: { id: string; name: string; slug: string; role: string }[];
}

export function createApp(overrides: Partial<Deps> = {}) {
  const deps: Deps = { ...defaultDeps, ...overrides };
  const app = new Hono<AppEnv>();

  /**
   * Permissions for the signed-in person, with the strong sign-in policy applied: a required
   * account past its grace period with no second step gets no roles or permissions here.
   */
  async function selfAccess(env: Env, user: { id: string; email: string; role?: string | null }) {
    const raw = await deps.access(env).effectivePermissions(user.id, {
      email: user.email,
      legacyAdmin: user.role === "admin",
    });
    const ctx = await deps.auth(env).$context;
    const mfa = await resolveMfa({ ctx, mfa: deps.mfa(env) }, user.id, raw);
    return { effective: withholdWhenBlocked(raw, mfa), mfa };
  }

  // Outermost: gives every request an id, logs it once, and lets background work outlive it.
  app.use("*", (c, next) => {
    const requestId = requestIdFrom(c.req.raw.headers);
    const started = Date.now();
    let waitUntil: ((promise: Promise<unknown>) => void) | undefined;
    try {
      const execution = c.executionCtx;
      waitUntil = (promise) => execution.waitUntil(promise);
    } catch {
      // No execution context outside the Workers runtime.
    }
    return withRequestContext({ requestId, env: c.env, waitUntil }, async () => {
      await next();
      c.res.headers.set("x-request-id", requestId);
      if (c.req.path.startsWith("/assets/") || c.req.path.startsWith("/brand/")) return;
      log(c.res.status >= 500 ? "error" : "info", "request", {
        method: c.req.method,
        // The pattern, not the path: paths can carry ids and query strings can carry tokens.
        route: routePath(c, -1),
        status: c.res.status,
        ms: Date.now() - started,
      });
    });
  });

  app.use("*", async (c, next) => {
    const ids = analyticsIds(c.env);
    const scriptSrc = ["'self'"];
    const connectSrc = ["'self'"];
    if (ids.ga4) {
      scriptSrc.push("https://www.googletagmanager.com");
      connectSrc.push(
        "https://www.google-analytics.com",
        "https://analytics.google.com",
        "https://region1.google-analytics.com",
        "https://www.googletagmanager.com",
      );
    }
    if (ids.cfBeacon) {
      scriptSrc.push("https://static.cloudflareinsights.com");
      connectSrc.push("https://cloudflareinsights.com");
    }
    return secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc,
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc,
        formAction: ["'self'", "https://accounts.google.com"],
        frameAncestors: ["'none'"],
      },
    })(c, next);
  });

  // Credentialed CORS for every trusted app origin, on the API only.
  app.use("/api/*", async (c, next) =>
    cors({
      origin: (origin) => (isTrustedOrigin(c.env, origin) ? origin : null),
      credentials: true,
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["content-type"],
      maxAge: 600,
    })(c, next),
  );

  // Liveness: the Worker answers. Readiness: it can sign someone in. Names only, because this is
  // public; staff see the reasons at /api/admin/system.
  app.get("/api/health", (c) => c.json({ ok: true, service: "accounts" }));
  app.get("/api/health/ready", async (c) => {
    c.header("cache-control", "no-store");
    const { ok, checks } = await checkHealth(c.env, deps.sql(c.env));
    return c.json(
      { ok, service: "accounts", checks: checks.map((k) => ({ name: k.name, ok: k.ok })) },
      ok ? 200 : 503,
    );
  });

  function tooMany(c: Context<AppEnv>, retryAfterSec: number) {
    c.header("retry-after", String(retryAfterSec));
    return c.json(
      { error: "RATE_LIMITED", message: "Too many requests. Wait a while and try again." },
      429,
    );
  }
  for (const [path, bucket] of [
    ["/api/analytics", "analytics"],
    ["/api/invite-request", "invite-request"],
    ["/api/auth/sign-in/*", "sign-in"],
    ["/api/auth/sign-up/*", "sign-up"],
    ["/api/auth/request-password-reset", "password-reset"],
    ["/api/keys/introspect", "introspect"],
  ] as const) {
    app.post(path, async (c, next) => {
      if (!(await edgeAllows(c.env, c.req.raw.headers, bucket))) return tooMany(c, 60);
      await next();
    });
  }
  app.post("/api/auth/request-password-reset", async (c, next) => {
    const sql = deps.sql(c.env);
    const ip = await hitRateLimit(sql, RATE_LIMITS.passwordResetIp, clientIp(c.req.raw.headers));
    if (!ip.ok) return tooMany(c, ip.retryAfterSec);
    const body = (await c.req.raw
      .clone()
      .json()
      .catch(() => null)) as { email?: unknown } | null;
    if (typeof body?.email === "string") {
      const perEmail = await hitRateLimit(sql, RATE_LIMITS.passwordResetEmail, body.email);
      // Same answer as a real request: a different one would say whether the address is in use.
      if (!perEmail.ok) return c.json({ status: true });
    }
    await next();
  });

  /**
   * First-party analytics ingest. Same-origin only. Closed catalogue (no PII).
   * Used by the browser after login / sign-up / consent, alongside consent-gated GA4.
   */
  app.post("/api/analytics", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const body = await readJson<{ name?: unknown; params?: unknown; path?: unknown }>(c);
    const parsed = parseFirstPartyEvent(
      body.name,
      body.params,
      body.path ?? c.req.header("referer"),
    );
    if (!parsed) return c.json({ error: "INVALID_EVENT" }, 400);
    await recordFirstParty(deps.analytics(c.env), parsed.name, parsed.params, parsed.path);
    return c.json({ ok: true });
  });

  // Resend delivery events (no cookie; verified with RESEND_WEBHOOK_SECRET).
  app.post("/api/webhooks/resend", async (c) => {
    const secret = c.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret) return c.json({ error: "WEBHOOK_DISABLED" }, 503);
    const body = await c.req.text();
    if (!(await verifyResendWebhook(secret, c.req.raw.headers, body))) {
      return c.json({ error: "INVALID_SIGNATURE" }, 401);
    }
    let payload: { type?: unknown; data?: { email_id?: unknown; emailId?: unknown } } = {};
    try {
      payload = JSON.parse(body) as typeof payload;
    } catch {
      return c.json({ error: "INVALID_JSON" }, 400);
    }
    const type = typeof payload.type === "string" ? payload.type : "";
    const resendId =
      (typeof payload.data?.email_id === "string" && payload.data.email_id) ||
      (typeof payload.data?.emailId === "string" && payload.data.emailId) ||
      "";
    if (!type.startsWith("email.") || !resendId) return c.json({ ok: true, ignored: true });
    const access = deps.access(c.env);
    const row = await access.getEmail(resendId);
    if (!row?.resendId) return c.json({ ok: true, unknown: true });
    const next = statusFromResendEvent(type);
    if (shouldUpdateEmailStatus(row.status, next)) {
      await access.updateEmailStatus(row.resendId, next);
    }
    return c.json({ ok: true });
  });

  app.get("/api/session", async (c) => {
    c.header("cache-control", "no-store");
    // Always the database, never the cookie cache: apps rely on this to learn a session was
    // ended (for example after the person enrols a second step).
    const session = await deps.auth(c.env).api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session) {
      return c.json<SessionResponse>({ authenticated: false, user: null, expiresAt: null }, 401);
    }
    const u = session.user;
    const { effective, mfa } = await selfAccess(c.env, {
      id: u.id,
      email: u.email,
      role: (u as { role?: string | null }).role,
    });
    const adapter = await sessionAdapter(deps.auth(c.env));
    const adminPolicy = usesAdminSessionPolicy({
      role: (u as { role?: string | null }).role,
      permissions: effective.permissionsClaim ?? effective.permissions,
    });
    const live = await sweepIdleSessions(adapter, u.id, sessionPolicy(adminPolicy).idleSec);
    if (!live.some((row) => row.id === session.session.id)) {
      return c.json<SessionResponse>({ authenticated: false, user: null, expiresAt: null }, 401);
    }
    const amr = await deps.mfa(c.env).sessionAuth(session.session.id);
    return c.json<SessionResponse>({
      authenticated: true,
      user: {
        id: u.id,
        email: u.email,
        name: u.name,
        image: u.image ?? null,
        emailVerified: u.emailVerified,
      },
      expiresAt: new Date(session.session.expiresAt).toISOString(),
      permissions: effective.permissionsClaim ?? effective.permissions,
      roles: effective.roles,
      ...identityClaims(effective),
      mfa,
      auth: authContextClaims(amr),
    });
  });

  // Firebase custom token for apps that still read Firestore (Home, Financial Quiz).
  app.post("/api/firebase-token", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const body = await readJson<{ projectId?: unknown }>(c);
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const sa = serviceAccounts(c.env).get(projectId);
    if (!sa) return c.json({ error: "UNKNOWN_PROJECT" }, 404);

    // Fresh from the database (not the 5-minute cookie cache), so a disabled account stops here.
    const session = await deps
      .auth(c.env)
      .api.getSession({ headers: c.req.raw.headers, query: { disableCookieCache: true } });
    if (!session) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const { user } = session;

    const links = deps.links(c.env);
    let uid = await links.get(user.id, projectId);
    if (!uid && user.emailVerified) {
      // Verified email (e.g. Google): adopt the existing Firebase account for that email.
      const existing = await lookupUidByEmail(sa, user.email, deps.fetch);
      if (existing) {
        uid = await links.put(user.id, projectId, existing);
      } else {
        // No Firebase user for this email yet: create one that carries the verified email
        // (Firestore rules may read request.auth.token.email). Best effort: on failure the
        // custom token still works, it just signs in an email-less user as before.
        try {
          await createFirebaseUser(
            sa,
            { localId: user.id, email: user.email, displayName: user.name },
            deps.fetch,
          );
        } catch (error) {
          log("error", "firebase_user_create_failed", { projectId, ...errorFields(error) });
        }
      }
    }
    if (!uid) uid = await links.put(user.id, projectId, user.id);

    const { effective } = await selfAccess(c.env, {
      id: user.id,
      email: user.email,
      role: (user as { role?: string | null }).role,
    });
    const claims = {
      lifesmart_user_id: user.id,
      permissions: effective.permissionsClaim ?? effective.permissions,
      ...identityClaims(effective),
    };
    try {
      await setCustomUserClaims(sa, uid, claims, deps.fetch);
    } catch (error) {
      log("error", "firebase_custom_claims_update_failed", { projectId, ...errorFields(error) });
    }
    const token = await createCustomToken(sa, uid, claims);
    return c.json({ token, uid, expiresIn: 3600 });
  });

  // OIDC discovery (the plugin marks these server-only, so they need explicit routes).
  const publicMeta = { headers: { "Access-Control-Allow-Origin": "*" } };
  app.get("/api/auth/.well-known/openid-configuration", (c) =>
    oidcEnabled(c.env)
      ? oauthProviderOpenIdConfigMetadata(oidcApi(deps.auth(c.env)), publicMeta)(c.req.raw)
      : c.notFound(),
  );
  app.get("/.well-known/oauth-authorization-server/api/auth", (c) =>
    oidcEnabled(c.env)
      ? oauthProviderAuthServerMetadata(oidcApi(deps.auth(c.env)), publicMeta)(c.req.raw)
      : c.notFound(),
  );

  // Better Auth's admin plugin routes are only used server-side (admin.ts checks, rate limits
  // and audit-logs every change), so they are not reachable over HTTP.
  app.all("/api/auth/admin/*", (c) => c.json({ error: "NOT_FOUND" }, 404));
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const path = c.req.path;
    let consentBody: { accept?: unknown; oauth_query?: unknown } | null = null;
    if (path.endsWith("/oauth2/consent") && c.req.method === "POST") {
      const rawBody: unknown = await c.req.raw
        .clone()
        .json()
        .catch(() => null);
      consentBody =
        rawBody && typeof rawBody === "object"
          ? (rawBody as { accept?: unknown; oauth_query?: unknown })
          : null;
    }
    const res = await deps.auth(c.env).handler(c.req.raw);

    // First-party: OIDC consent allow/deny (clients without skip_consent).
    if (consentBody && res.ok) {
      const accept = Boolean(consentBody.accept);
      const client = clientIdFromOAuthQuery(consentBody.oauth_query) ?? "unknown";
      background(
        "analytics",
        recordFirstParty(deps.analytics(c.env), "sso_authorize", {
          client,
          outcome: accept ? "allow" : "deny",
        }),
      );
    }

    // First-party: successful authorize redirect for skip-consent clients.
    if (path.includes("/oauth2/authorize") && (res.status === 302 || res.status === 303)) {
      const location = res.headers.get("location") ?? "";
      if (/[?&]code=/.test(location)) {
        const client =
          slugId(c.req.query("client_id") ?? "") ||
          clientIdFromOAuthQuery(c.req.query("oauth_query")) ||
          "unknown";
        background(
          "analytics",
          recordFirstParty(deps.analytics(c.env), "sso_authorize", {
            client,
            outcome: "allow",
          }),
        );
      }
    }

    return res;
  });

  registerAdminRoutes(app, {
    ...deps,
    onPermissionDenied: (env, resource) => {
      background(
        "analytics",
        recordFirstParty(deps.analytics(env), "permission_denied", { resource }),
      );
    },
  });

  registerAnalyticsApi(app, {
    query: (env) => deps.analyticsQuery(env),
    keys: (env) => deps.keys(env),
  });

  // Central key introspection (server-to-server). Never returns plaintext.
  app.post("/api/keys/introspect", async (c) => {
    c.header("cache-control", "no-store");
    const gate = verifyIntrospectCaller(c.req.raw.headers, c.env.KEYS_INTROSPECT_SECRET);
    if (gate === "disabled") return c.json({ error: "introspect_disabled" }, 503);
    if (gate === "unauthorized") return c.json({ error: "unauthorized" }, 401);
    let body: { token?: unknown; app?: unknown } = {};
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token) return c.json({ active: false });
    const expectedApp = typeof body.app === "string" ? body.app.trim() : undefined;
    const result = await introspectKey(deps.keys(c.env), token, { expectedApp });
    return c.json(result);
  });

  // QR code for the authenticator-app setup link (rendered here so no script is loaded
  // from elsewhere). Needs a session; nothing is stored or logged.
  app.post("/api/security/totp-qr", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<{ uri?: unknown }>(c);
    if (!isTotpUri(body.uri)) return c.json({ error: "INVALID_URI" }, 400);
    return c.json({ svg: totpQrSvg(body.uri) });
  });

  async function launcherPayload(
    env: Env,
    user: { id: string; email: string; name?: string | null; role?: string | null },
  ) {
    const access = deps.access(env);
    const { effective } = await selfAccess(env, user);
    const clients = await access.listLauncherClients();
    let entitlements: OrgEntitlementSnapshot[] = [];
    let organisationName = effective.organisationName;
    if (effective.org?.id) {
      const org = await access.orgs.get(effective.org.id);
      if (org) {
        entitlements = org.entitlements;
        organisationName = org.name;
      }
    }
    const apps = buildLauncherApps({
      clients,
      principal: effective.principal,
      entitlements,
      organisationName,
      roleNames: effective.roles.map((r) => r.name),
      permissions: effective.permissions,
      staging: isStagingAccountsUrl(env.ACCOUNTS_URL),
    });
    return {
      apps,
      audience: audienceFromIdentity({
        principal: effective.principal,
        roleNames: effective.roles.map((r) => r.name),
        permissions: effective.permissions,
      }),
      organisationName,
      effective,
    };
  }

  async function requireLiveSession(c: Context<AppEnv>) {
    const auth = deps.auth(c.env);
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) } as const;
    const u = session.user as typeof session.user & { role?: string | null };
    const { effective } = await selfAccess(c.env, u);
    const adapter = await sessionAdapter(auth);
    const adminPolicy = usesAdminSessionPolicy({
      role: u.role,
      permissions: effective.permissionsClaim ?? effective.permissions,
    });
    const policy = sessionPolicy(adminPolicy);
    const live = await sweepIdleSessions(adapter, u.id, policy.idleSec);
    if (!live.some((row) => row.id === session.session.id)) {
      return { error: c.json({ error: "UNAUTHENTICATED" }, 401) } as const;
    }
    return { auth, session, user: u, adapter, live, policy, adminPolicy };
  }

  app.get("/api/me/sessions", async (c) => {
    c.header("cache-control", "no-store");
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    const sessions = g.live
      .map((row) => toPublicSession(row, { currentId: g.session.session.id }))
      .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());
    return c.json({
      sessions,
      currentId: g.session.session.id,
      policy: {
        admin: g.adminPolicy,
        expiresLabel: g.policy.expiresLabel,
        idleLabel: g.policy.idleLabel,
        copy: sessionLifetimeCopy(g.adminPolicy),
      },
    });
  });

  app.post("/api/me/sessions/revoke", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    const body = await readJson<{ id?: unknown }>(c);
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return c.json({ error: "INVALID", message: "Choose a device to sign out." }, 400);
    const row = g.live.find((s) => s.id === id);
    if (!row)
      return c.json({ error: "NOT_FOUND", message: "That device is already signed out." }, 404);
    const ok = await deleteSessionById(g.adapter, id);
    if (!ok)
      return c.json({ error: "REVOKE_FAILED", message: "Could not sign out that device." }, 500);
    return c.json({ ok: true, current: id === g.session.session.id });
  });

  app.post("/api/me/sessions/revoke-others", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    let count = 0;
    for (const row of g.live) {
      if (row.id === g.session.session.id) continue;
      if (await deleteSessionById(g.adapter, row.id)) count += 1;
    }
    return c.json({ ok: true, count });
  });

  app.get("/api/me/connected-apps", async (c) => {
    c.header("cache-control", "no-store");
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    if (!oidcEnabled(c.env)) return c.json({ apps: [] });
    const apps = await listConnectedApps(g.auth, g.user.id);
    return c.json({ apps });
  });

  app.post("/api/me/connected-apps/revoke", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const g = await requireLiveSession(c);
    if ("error" in g) return g.error;
    if (!oidcEnabled(c.env)) return c.json({ error: "OIDC_DISABLED" }, 404);
    const body = await readJson<{ clientId?: unknown }>(c);
    const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
    const result = await revokeConnectedApp(g.auth, g.user.id, clientId);
    if (!result) return c.json({ error: "NOT_FOUND", message: "That app is not connected." }, 404);
    return c.json({ ok: true, ...result });
  });

  // Launcher tiles for Home, plus any apps this person has already signed in to.
  app.get("/api/me/apps", async (c) => {
    c.header("cache-control", "no-store");
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const payload = await launcherPayload(c.env, user);
    return c.json({
      apps: payload.apps,
      audience: payload.audience,
      linked: await deps.access(c.env).linkedApps(user.id),
    });
  });

  app.post("/api/me/apps/:id/request-access", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const appId = slugId(c.req.param("id") ?? "");
    const payload = await launcherPayload(c.env, user);
    const tile = payload.apps.find((a) => a.id === appId);
    if (!tile) return c.json({ error: "UNKNOWN_APP" }, 404);
    if (!tile.locked) return c.json({ error: "ALREADY_AVAILABLE" }, 400);
    const hit = await hitRateLimit(deps.sql(c.env), RATE_LIMITS.accessRequestUser, user.id);
    if (!hit.ok) return tooMany(c, hit.retryAfterSec);
    const access = deps.access(c.env);
    const orgId = payload.effective.org?.id;
    const recipients = new Set<string>();
    if (orgId) {
      const members = await access.orgs.listMembers(orgId);
      for (const member of members) {
        if ((member.role === "owner" || member.role === "admin") && member.email) {
          recipients.add(member.email.toLowerCase());
        }
      }
    }
    if (!recipients.size) {
      for (const email of await access.listAdminEmails()) recipients.add(email.toLowerCase());
    }
    recipients.delete(user.email.toLowerCase());
    await access.audit({
      actorId: user.id,
      actorEmail: user.email,
      action: "app.access.requested",
      target: tile.id,
      detail: {
        appName: tile.name,
        organisationName: payload.organisationName,
        recipients: [...recipients],
      },
    });
    const accountsUrl = c.env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com";
    let notified = 0;
    for (const to of recipients) {
      const mail = accessRequestMail({
        to,
        requesterEmail: user.email,
        requesterName: user.name ?? null,
        appName: tile.name,
        orgName: payload.organisationName,
        accountsUrl,
      });
      try {
        if (emailEnabled(c.env)) {
          await sendAndLogMail(c.env, mail, deps.fetch, access, {
            userId: user.id,
            via: "access_request",
            appId: tile.id,
          });
        } else {
          await access.recordEmail({
            toEmail: to,
            fromEmail: c.env.EMAIL_FROM ?? null,
            subject: mail.subject,
            template: "access_request",
            status: "queued",
            meta: { via: "access_request", appId: tile.id, dryRun: true },
          });
        }
        notified += 1;
      } catch {
        // One admin failing must not block the others.
      }
    }
    return c.json({
      ok: true,
      notified,
      ask: tile.ask,
    });
  });

  app.post("/api/invite-request", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const body = await readJson<{ email?: unknown; token?: unknown }>(c);
    const email = typeof body.email === "string" ? body.email.trim() : "";
    if (!isEmail(email)) {
      return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    }
    const sql = deps.sql(c.env);
    for (const [limit, key] of [
      [RATE_LIMITS.inviteRequestIp, clientIp(c.req.raw.headers)],
      [RATE_LIMITS.inviteRequestEmail, email],
    ] as const) {
      const hit = await hitRateLimit(sql, limit, key);
      if (!hit.ok) return tooMany(c, hit.retryAfterSec);
    }
    const token = typeof body.token === "string" ? body.token.trim() : "";
    const access = deps.access(c.env);
    const recipients = new Set<string>();
    if (token && token.length <= 200) {
      const invite = await access.findInviteByTokenHash(await hashInviteToken(token));
      if (invite?.invitedBy) {
        const inviterEmail = await access.emailForUser(invite.invitedBy);
        if (inviterEmail) recipients.add(inviterEmail.toLowerCase());
      }
    }
    if (!recipients.size) {
      for (const adminEmail of await access.listAdminEmails())
        recipients.add(adminEmail.toLowerCase());
    }
    recipients.delete(email.toLowerCase());
    await access.audit({
      actorId: null,
      actorEmail: email,
      action: "invite.requested",
      target: email,
      detail: { tokenPresent: Boolean(token), recipients: [...recipients] },
    });
    const accountsUrl = c.env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com";
    // An attacker with many addresses still cannot flood every admin's inbox.
    if (!(await hitRateLimit(sql, RATE_LIMITS.inviteRequestMail, "all")).ok) {
      log("warn", "invite_request.mail_capped", {});
      return c.json({ ok: true, notified: 0 });
    }
    let notified = 0;
    for (const to of recipients) {
      const mail = inviteRequestMail({ to, requesterEmail: email, accountsUrl });
      try {
        if (emailEnabled(c.env)) {
          await sendAndLogMail(c.env, mail, deps.fetch, access, {
            via: "invite_request",
            requesterEmail: email,
          });
        } else {
          await access.recordEmail({
            toEmail: to,
            fromEmail: c.env.EMAIL_FROM ?? null,
            subject: mail.subject,
            template: "invite_request",
            status: "queued",
            meta: { via: "invite_request", requesterEmail: email, dryRun: true },
          });
        }
        notified += 1;
      } catch {
        // One recipient failing must not block the others.
      }
    }
    return c.json({ ok: true, notified });
  });

  app.get("/go/:id", async (c) => {
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) {
      return c.redirect(`/sign-in?redirect=${encodeURIComponent(c.req.path)}`);
    }
    const appId = slugId(c.req.param("id") ?? "");
    const payload = await launcherPayload(c.env, user);
    const tile = payload.apps.find((a) => a.id === appId);
    if (!tile || tile.locked) return c.redirect("/apps");
    return c.redirect(tile.url);
  });

  function profilePatchAllowed(c: Context<AppEnv>): boolean {
    const authz = c.req.header("authorization") ?? "";
    if (/^Bearer\s+\S+/i.test(authz)) return true;
    return sameSiteRequest(c);
  }

  app.get("/api/profile/me", async (c) => {
    c.header("cache-control", "no-store");
    const auth = deps.auth(c.env);
    const user = await resolveProfileUser(auth, c.env, c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    const profile = await loadPublicProfile(deps.access(c.env), {
      ...user,
      emailVerified: session?.user
        ? (session.user as { emailVerified?: boolean }).emailVerified
        : undefined,
    });
    return c.json({ profile });
  });

  app.patch("/api/profile/me", async (c) => {
    c.header("cache-control", "no-store");
    if (!profilePatchAllowed(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const auth = deps.auth(c.env);
    const user = await resolveProfileUser(auth, c.env, c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<Record<string, unknown>>(c);
    const parsed = parseProfilePatch(body as Record<string, unknown>);
    if ("error" in parsed) {
      return c.json({ error: parsed.error, ...(parsed.field ? { field: parsed.field } : {}) }, 400);
    }
    const access = deps.access(c.env);
    const result = await persistProfilePatch(auth, access, user.id, parsed);
    if (!result.ok) {
      const status = (result.status === 404 ? 404 : 400) as 400 | 404;
      return c.json({ error: result.error }, status);
    }
    await markOnboardingProfileDone(access, user.id, {
      name: result.user.name,
      image: result.user.image,
    });
    const profile = await loadPublicProfile(access, result.user);
    return c.json({ profile });
  });

  app.post("/api/profile/avatar", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const auth = deps.auth(c.env);
    const user = await sessionUser(auth, c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const contentType = c.req.header("content-type") || "";
    if (!contentType.startsWith("image/")) return c.json({ error: "INVALID_IMAGE" }, 400);
    const bytes = await c.req.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 500 * 1024) {
      return c.json({ error: "INVALID_IMAGE" }, 400);
    }
    const url = await storeAvatarInR2(c.env, user.id, bytes, contentType);
    if (!url) return c.json({ error: "AVATAR_STORAGE_DISABLED" }, 503);
    const access = deps.access(c.env);
    const result = await persistProfilePatch(auth, access, user.id, { image: url });
    if (!result.ok) {
      const status = (result.status === 404 ? 404 : 400) as 400 | 404;
      return c.json({ error: result.error }, status);
    }
    await markOnboardingProfileDone(access, user.id, { name: result.user.name, image: url });
    const profile = await loadPublicProfile(access, result.user);
    return c.json({ url, profile });
  });

  // First-login onboarding checklist + permission-driven apps directory.
  app.get("/api/me/onboarding", async (c) => {
    c.header("cache-control", "no-store");
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const access = deps.access(c.env);
    let settings;
    try {
      settings = await access.getOnboardingSettings();
    } catch {
      return c.json({
        checklist: false,
        appsDirectory: false,
        progress: null,
        apps: [],
        resourceLinks: [],
      });
    }
    const { effective } = await selfAccess(c.env, user);
    const { appsForIdentity } = await import("./onboarding");
    const progress = settings.checklist ? await access.getOnboardingProgress(user.id) : null;
    return c.json({
      checklist: settings.checklist,
      appsDirectory: settings.appsDirectory,
      resourceLinks: settings.resourceLinks,
      progress: progress
        ? {
            profileDone: progress.profileDone,
            securityDone: progress.securityDone,
            appsDone: progress.appsDone,
            dismissed: Boolean(progress.dismissedAt),
          }
        : null,
      apps: settings.appsDirectory
        ? appsForIdentity(effective.permissions, effective.principal, effective.entitlements).map(
            (a) => ({
              id: a.id,
              name: a.name,
              url: a.url,
              blurb: a.blurb,
            }),
          )
        : [],
      accessLevel: effective.roles.map((r) => r.name),
    });
  });

  app.post("/api/me/onboarding", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<{
      profileDone?: unknown;
      securityDone?: unknown;
      appsDone?: unknown;
      dismiss?: unknown;
    }>(c);
    const access = deps.access(c.env);
    const patch: {
      profileDone?: boolean;
      securityDone?: boolean;
      appsDone?: boolean;
      dismissedAt?: Date | null;
    } = {};
    if (typeof body.profileDone === "boolean") patch.profileDone = body.profileDone;
    if (typeof body.securityDone === "boolean") patch.securityDone = body.securityDone;
    if (typeof body.appsDone === "boolean") patch.appsDone = body.appsDone;
    if (body.dismiss === true) patch.dismissedAt = new Date();
    const progress = await access.setOnboardingProgress(user.id, patch);
    return c.json({
      progress: {
        profileDone: progress.profileDone,
        securityDone: progress.securityDone,
        appsDone: progress.appsDone,
        dismissed: Boolean(progress.dismissedAt),
      },
    });
  });

  app.post("/api/me/active-org", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const session = await deps.auth(c.env).api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!session) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const body = await readJson<{ organisationId?: unknown }>(c);
    const organisationId =
      typeof body.organisationId === "string" ? body.organisationId.trim() : "";
    if (!organisationId)
      return c.json({ error: "INVALID_ORG", message: "Choose an organisation." }, 400);
    try {
      await deps.access(c.env).orgs.setActive(session.user.id, organisationId, session.session.id);
    } catch (error) {
      if (isOrgRuleError(error)) {
        return c.json({ error: error.code, message: error.message }, 400);
      }
      throw error;
    }
    return c.json({ ok: true });
  });

  // Pages. `redirect` is validated against the same origin policy as CORS.
  const home = (env: Env) => new URL("/", env.ACCOUNTS_URL).toString();
  const common = (c: Context<AppEnv>, redirect: string): PageOptions => {
    const ids = analyticsIds(c.env);
    const cookieDomain = (c.env.COOKIE_DOMAIN ?? "").replace(/^\./, "");
    return {
      redirect,
      google: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
      mail: emailEnabled(c.env),
      inviteOnly: signupMode(c.env) === "invite",
      privacyUrl: c.env.PRIVACY_URL,
      termsUrl: c.env.TERMS_URL,
      appName: appNameFor(redirect, c.req.query("client_id")),
      siteUrl: c.env.ACCOUNTS_URL,
      path: c.req.path,
      ga4MeasurementId: ids.ga4 || undefined,
      cfBeaconToken: ids.cfBeacon || undefined,
      consentCookieDomain: cookieDomain ? `.${cookieDomain}` : undefined,
    };
  };
  const render = (c: Context<AppEnv>, kind: Kind, opts: PageOptions, status = 200) => {
    c.header("cache-control", "no-store");
    return c.html(page(kind, opts), status as 200);
  };
  const authContext = (c: Context<AppEnv>, redirect: string): authPages.AuthContext => {
    const ids = analyticsIds(c.env);
    const cookieDomain = (c.env.COOKIE_DOMAIN ?? "").replace(/^\./, "");
    return {
      site: {
        origin: c.env.ACCOUNTS_URL,
        path: c.req.path,
        privacyUrl: c.env.PRIVACY_URL || "https://lifesmartfinance.com/privacy",
        termsUrl: c.env.TERMS_URL,
        ga4: ids.ga4 || undefined,
        cfBeacon: ids.cfBeacon || undefined,
        consentDomain: cookieDomain ? `.${cookieDomain}` : undefined,
      },
      redirect,
      appName: appNameFor(redirect, c.req.query("client_id")),
      google: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
      mail: emailEnabled(c.env),
      inviteOnly: signupMode(c.env) === "invite",
    };
  };
  const send = (
    c: Context<AppEnv>,
    html: { toString(): string | Promise<string> },
    status = 200,
  ) => {
    c.header("cache-control", "no-store");
    return c.html(toHtml(html), status as 200);
  };
  const errorPage = (
    c: Context<AppEnv>,
    code: string,
    status = 200,
    extra: { token?: string; reference?: string; copy?: AuthErrorCopy } = {},
  ) =>
    send(c, authPages.errorPage(authContext(c, ""), extra.copy ?? errorCopy(code), extra), status);
  const returnTo = (c: Context<AppEnv>, param = "redirect") =>
    safeRedirect(c.env, c.req.query(param), home(c.env));

  app.get("/sign-in", (c) => {
    const notice = c.req.query("deleted")
      ? "Your LifeSmart account has been deleted."
      : c.req.query("reset")
        ? "Your password has been changed. Sign in with the new one."
        : undefined;
    return send(c, authPages.signInPage(authContext(c, returnTo(c)), { notice }));
  });
  app.get("/sign-up", (c) => send(c, authPages.signUpPage(authContext(c, returnTo(c)))));
  // Signs out of this browser, then goes back to the app that asked or says that it is done.
  app.get("/sign-out", (c) => {
    const redirect = returnTo(c);
    return send(c, authPages.signOutPage(authContext(c, redirect), redirect !== home(c.env)));
  });
  // Password reset (only when email is configured).
  app.get("/forgot-password", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    return send(c, authPages.forgotPage(authContext(c, returnTo(c))));
  });
  app.get("/reset-password", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    c.header("referrer-policy", "no-referrer");
    const token = c.req.query("error") ? "" : (c.req.query("token") ?? "");
    return send(c, authPages.resetPage(authContext(c, returnTo(c)), token));
  });
  // Invitation link: name and email prefilled; the token goes with the sign-up request.
  app.get("/invite", async (c) => {
    c.header("referrer-policy", "no-referrer");
    const token = c.req.query("token") ?? "";
    const invite = await inviteForToken(deps.access(c.env), token);
    if (!invite) return errorPage(c, "invite_invalid", 410, { token });
    const org = invite.organisationId
      ? await deps.access(c.env).orgs.get(invite.organisationId)
      : null;
    return send(
      c,
      authPages.invitePage(authContext(c, ""), {
        token,
        email: invite.email,
        name: invite.name,
        organisation: org?.name,
      }),
    );
  });
  // "Check your email" after sign-up, with resend.
  app.get("/check-email", (c) =>
    send(
      c,
      authPages.checkEmailPage(
        authContext(c, returnTo(c, "continue")),
        (c.req.query("email") ?? "").slice(0, 254),
      ),
    ),
  );
  app.get("/error", (c) =>
    errorPage(c, c.req.query("error") ?? "", 200, { token: c.req.query("token") ?? "" }),
  );
  // OIDC consent. First-party clients skip it; a client registered without skip_consent lands here.
  app.get("/consent", async (c) => {
    if (!oidcEnabled(c.env)) return c.notFound();
    const known = consentAppFor(
      c.req.query("client_id") ?? "",
      await deps.access(c.env).listLauncherClients(),
    );
    const session = await deps.auth(c.env).api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    return send(
      c,
      authPages.consentPage(authContext(c, ""), {
        name: known?.name ?? null,
        icon: known?.icon ?? null,
        email: session?.user?.email,
      }),
    );
  });
  const NOTICES: Record<string, string> = {
    verified: "Thanks, your email is confirmed.",
    "email-changed": "Your email address has been changed and confirmed.",
    linked: "Google is now connected to your account.",
    welcome: "Welcome to LifeSmart! Your account is ready.",
  };
  async function loadAccountOpts(c: Context<AppEnv>, path: string) {
    const session = await deps
      .auth(c.env)
      .api.getSession({ headers: c.req.raw.headers, query: { disableCookieCache: true } });
    if (!session) return null;
    const user = session.user as typeof session.user & {
      role?: string | null;
      banned?: boolean | null;
    };
    const access = deps.access(c.env);
    const staff = await access.getStaffProfile(user.id);
    const { effective, mfa } = await selfAccess(c.env, user);
    return {
      ...common(c, ""),
      path,
      mfa,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      isAdmin: canOpenAccountsAdmin(
        effective.permissions,
        isAdmin(user) && mfa.state !== "blocked",
      ),
      image: user.image ?? null,
      jobTitle: staff.jobTitle ?? undefined,
      employeeType: staff.employeeType ?? undefined,
      organisation: effective.organisationName ?? staff.organisation,
      organisations: effective.memberships.length > 1 ? effective.memberships : undefined,
      activeOrganisationId: effective.org?.id,
      timezone: staff.timezone,
      themePreference: staff.themePreference,
      notifyEmailProduct: staff.notifyEmailProduct,
      notifyEmailSecurity: staff.notifyEmailSecurity,
      roleNames: effective.roles.map((r) => r.name),
      permissions: effective.permissionsClaim ?? effective.permissions,
    };
  }
  app.get("/", async (c) => {
    const error = c.req.query("error");
    if (error) return errorPage(c, error);
    const opts = await loadAccountOpts(c, "/");
    if (!opts) return c.redirect("/sign-in");
    const notice = Object.keys(NOTICES).find((k) => c.req.query(k) !== undefined);
    return render(c, "account", {
      ...opts,
      ...(notice ? { notice: NOTICES[notice] } : {}),
    });
  });
  app.get("/apps", async (c) => {
    const opts = await loadAccountOpts(c, "/apps");
    if (!opts) return c.redirect("/sign-in?redirect=%2Fapps");
    return render(c, "apps", opts);
  });
  app.get("/security", async (c) => {
    const opts = await loadAccountOpts(c, "/security");
    if (!opts) return c.redirect("/sign-in?redirect=%2Fsecurity");
    return render(c, "security", {
      ...opts,
      sessionLifetime: sessionLifetimeCopy(Boolean(opts.isAdmin)),
    });
  });
  app.get("/security/not-me", async (c) => {
    const token = c.req.query("token") ?? "";
    const parsed = await verifyNotMeToken(c.env.BETTER_AUTH_SECRET, token);
    if (!parsed) return errorPage(c, "invalid_token");
    const auth = deps.auth(c.env);
    const adapter = await sessionAdapter(auth);
    const rows = await listUserSessions(adapter, parsed.userId);
    const row = rows.find((s) => s.id === parsed.sessionId);
    if (row) await deleteSessionById(adapter, parsed.sessionId);
    const ctx = await auth.$context;
    const user = await ctx.internalAdapter.findUserById(parsed.userId);
    if (user?.email && emailEnabled(c.env)) {
      try {
        await auth.api.requestPasswordReset({
          body: {
            email: user.email,
            redirectTo: new URL("/reset-password", c.env.ACCOUNTS_URL).toString(),
          },
        });
      } catch (error) {
        log("error", "not-me_password_reset_failed", { ...errorFields(error) });
      }
    }
    return errorPage(c, "not_me");
  });
  app.get("/privacy", async (c) => {
    const opts = await loadAccountOpts(c, "/privacy");
    if (!opts) return c.redirect("/sign-in?redirect=%2Fprivacy");
    return render(c, "privacy", opts);
  });
  app.get("/access", async (c) => {
    const opts = await loadAccountOpts(c, "/access");
    if (!opts) return c.redirect("/sign-in?redirect=%2Faccess");
    return render(c, "access", {
      ...opts,
      permissions: opts.isAdmin ? opts.permissions : undefined,
    });
  });
  // Backwards-compatible deep links for emails and bookmarks.
  app.get("/account", (c) => c.redirect("/", 302));
  app.get("/security/2fa", (c) => c.redirect("/security#2fa", 302));
  app.get("/security/password", (c) => c.redirect("/security#password", 302));
  app.get("/privacy/delete", (c) => c.redirect("/privacy#delete", 302));
  app.get("/permissions", (c) => c.redirect("/access", 302));
  app.get("/profile", async (c) => {
    const error = c.req.query("error");
    if (error) return errorPage(c, error);
    const auth = deps.auth(c.env);
    const actor = await sessionUser(auth, c.req.raw.headers);
    if (!actor) return c.redirect("/sign-in?redirect=%2Fprofile");
    const access = deps.access(c.env);
    const { effective: actorEffective, mfa: actorMfa } = await selfAccess(c.env, actor);
    const targetId = (c.req.query("user") ?? "").trim();
    const ctx = await auth.$context;
    let subjectId = actor.id;
    let editingOther = false;
    if (targetId && targetId !== actor.id) {
      const claim = actorEffective.permissionsClaim ?? actorEffective.permissions;
      if (!hasKey(claim, "accounts.users.staff")) return errorPage(c, "not_found", 404);
      const found = await ctx.internalAdapter.findUserById(targetId);
      if (!found) return errorPage(c, "not_found", 404);
      subjectId = found.id;
      editingOther = true;
    }
    const subjectRow = await ctx.internalAdapter.findUserById(subjectId);
    if (!subjectRow) return errorPage(c, "not_found", 404);
    const staff = await access.getStaffProfile(subjectRow.id);
    const effective = await access.effectivePermissions(subjectRow.id, {
      email: subjectRow.email,
      legacyAdmin: (subjectRow as { role?: string | null }).role === "admin",
    });
    const audience = audienceFromIdentity({
      principal: effective.principal,
      roleNames: effective.roles.map((r) => r.name),
      permissions: effective.permissions,
    });
    const isPupil = audience === "pupil";
    const organisationLocked = !editingOther && (isPupil || Boolean(effective.organisationName));
    const jobTitleLocked = !editingOther && isPupil;
    const workLockReason = editingOther
      ? undefined
      : isPupil
        ? "Your school sets organisation and job title. Ask a teacher if something looks wrong."
        : organisationLocked
          ? "This organisation comes from your membership, so it cannot be edited here."
          : undefined;
    return render(c, "profile", {
      ...common(c, ""),
      path: editingOther ? `/profile?user=${encodeURIComponent(subjectRow.id)}` : "/profile",
      email: subjectRow.email,
      name: subjectRow.name,
      emailVerified: subjectRow.emailVerified,
      image: subjectRow.image ?? null,
      isAdmin: canOpenAccountsAdmin(
        actorEffective.permissions,
        isAdmin(actor) && actorMfa.state !== "blocked",
      ),
      jobTitle: staff.jobTitle ?? undefined,
      employeeType: staff.employeeType ?? undefined,
      organisation: effective.organisationName ?? staff.organisation,
      timezone: staff.timezone,
      themePreference: staff.themePreference,
      notifyEmailProduct: staff.notifyEmailProduct,
      notifyEmailSecurity: staff.notifyEmailSecurity,
      roleNames: effective.roles.map((r) => r.name),
      profileUserId: editingOther ? subjectRow.id : undefined,
      profileEditingOther: editingOther,
      jobTitleLocked,
      organisationLocked,
      workLockReason,
    });
  });
  async function requireAdminPage(c: Context<AppEnv>, redirectPath: string) {
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) {
      return {
        error: c.redirect(
          `/sign-in?redirect=${encodeURIComponent(redirectPath)}`,
        ) as unknown as Response,
      };
    }
    const { effective, mfa } = await selfAccess(c.env, user);
    if (mfa.state === "blocked")
      return { error: c.redirect("/security?mfa=required") as unknown as Response };
    if (!canOpenAccountsAdmin(effective.permissions, isAdmin(user))) {
      background(
        "analytics",
        recordFirstParty(deps.analytics(c.env), "permission_denied", { resource: "admin" }),
      );
      return {
        error: errorPage(c, "", 403, {
          copy: {
            title: "Staff only",
            body: "The admin area is only for LifeSmart staff.",
            action: { label: "Your account", href: "/" },
          },
        }),
      };
    }
    const staff = await deps.access(c.env).getStaffProfile(user.id);
    return { staff, user };
  }
  function adminPage(
    c: Context<AppEnv>,
    section: string,
    title: string,
    extra: Partial<PageOptions> = {},
  ) {
    return render(c, "admin", {
      ...common(c, ""),
      google: false,
      adminSection: section,
      adminTitle: title,
      adminScripts: extra.adminScripts || adminPageScripts(section),
      ...extra,
    });
  }
  app.get("/admin", async (c) => {
    const gate = await requireAdminPage(c, "/admin");
    if ("error" in gate && gate.error) return gate.error;
    return adminPage(c, "home", "Admin Home", {
      themePreference: gate.staff!.themePreference,
      name: gate.user!.name,
      email: gate.user!.email,
      image: gate.user!.image ?? null,
    });
  });
  const ADMIN_LIST: { path: string; section: string; title: string }[] = [
    { path: "/admin/users", section: "users", title: "Users" },
    { path: "/admin/invites", section: "invites", title: "Invites" },
    { path: "/admin/roles", section: "roles", title: "Roles and permissions" },
    { path: "/admin/domains", section: "domains", title: "Domains" },
    { path: "/admin/orgs", section: "orgs", title: "Organisations" },
    { path: "/admin/orgs/new", section: "org-new", title: "New organisation" },
    { path: "/admin/audit", section: "audit", title: "Audit log" },
    { path: "/admin/emails", section: "emails", title: "Email log" },
    { path: "/admin/keys", section: "keys", title: "API keys" },
    { path: "/admin/onboarding", section: "onboarding", title: "Onboarding" },
  ];
  for (const route of ADMIN_LIST) {
    app.get(route.path, async (c) => {
      const gate = await requireAdminPage(c, route.path);
      if ("error" in gate && gate.error) return gate.error;
      return adminPage(c, route.section, route.title, {
        themePreference: gate.staff!.themePreference,
        name: gate.user!.name,
        email: gate.user!.email,
        image: gate.user!.image ?? null,
      });
    });
  }
  app.get("/admin/users/:id", async (c) => {
    const path = `/admin/users/${c.req.param("id")}`;
    const gate = await requireAdminPage(c, path);
    if ("error" in gate && gate.error) return gate.error;
    return adminPage(c, "user", "Person", {
      themePreference: gate.staff!.themePreference,
      adminEntityId: c.req.param("id"),
      name: gate.user!.name,
      email: gate.user!.email,
      image: gate.user!.image ?? null,
    });
  });
  app.get("/admin/roles/:id", async (c) => {
    const path = `/admin/roles/${c.req.param("id")}`;
    const gate = await requireAdminPage(c, path);
    if ("error" in gate && gate.error) return gate.error;
    return adminPage(c, "role", "Role", {
      themePreference: gate.staff!.themePreference,
      adminEntityId: c.req.param("id"),
      name: gate.user!.name,
      email: gate.user!.email,
      image: gate.user!.image ?? null,
    });
  });
  app.get("/admin/orgs/:id", async (c) => {
    const id = c.req.param("id");
    if (id === "new") return c.notFound();
    const path = `/admin/orgs/${id}`;
    const gate = await requireAdminPage(c, path);
    if ("error" in gate && gate.error) return gate.error;
    const tab = c.req.query("tab") || "members";
    return adminPage(c, "org", "Organisation", {
      themePreference: gate.staff!.themePreference,
      adminEntityId: id,
      adminOrgTab: tab,
      name: gate.user!.name,
      email: gate.user!.email,
      image: gate.user!.image ?? null,
    });
  });
  const script = (body: string) => (c: Context<AppEnv>) => {
    c.header("content-type", "text/javascript; charset=utf-8");
    c.header("cache-control", "public, max-age=300");
    return c.body(body);
  };
  // The address changes with the content, so a browser never needs to ask twice.
  for (const [name, asset] of Object.entries(CLIENT_ASSETS)) {
    app.get(`/assets/${name}`, (c) => {
      const current = c.req.query("v") === asset.hash;
      c.header("content-type", asset.type);
      c.header(
        "cache-control",
        current ? "public, max-age=31536000, immutable" : "public, max-age=300",
      );
      return c.body(asset.body);
    });
  }
  app.get("/assets/accounts.js", script(ACCOUNT_JS));
  app.get("/assets/admin.js", script(ADMIN_JS));
  for (const [path, body] of Object.entries(ADMIN_PAGE_SCRIPTS)) {
    app.get(path, script(body));
  }
  app.get("/assets/analytics-boot.js", script(ANALYTICS_BOOT_JS));
  app.get("/assets/lifesmart-analytics.js", script(LIFESMART_ANALYTICS_JS));
  app.get("/assets/fonts/:name", (c) => {
    const bytes = fontBytes(c.req.param("name"));
    if (!bytes) return c.notFound();
    c.header("content-type", "font/woff2");
    c.header("cache-control", "public, max-age=31536000, immutable");
    return c.body(bytes as unknown as ArrayBuffer);
  });
  const brand = (name: string) => (c: Context<AppEnv>) => {
    const asset = brandAsset(name);
    if (!asset) return c.notFound();
    c.header("content-type", asset.type);
    c.header("cache-control", "public, max-age=86400");
    return c.body(asset.bytes as unknown as ArrayBuffer);
  };
  app.get("/favicon.ico", brand("favicon.ico"));
  app.get("/apple-touch-icon.png", brand("apple-touch-icon.png"));
  app.get("/brand/:name", (c) => {
    const name = c.req.param("name");
    const asset = brandAsset(name);
    if (!asset) return c.notFound();
    c.header("content-type", asset.type);
    c.header("cache-control", "public, max-age=86400");
    return c.body(asset.bytes as unknown as ArrayBuffer);
  });
  app.get("/manifest.webmanifest", (c) => {
    c.header("content-type", "application/manifest+json; charset=utf-8");
    c.header("cache-control", "public, max-age=3600");
    return c.body(webManifest(c.env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com"));
  });

  // An unknown page may be a mistyped link, so it gets the site's own page. An unknown API path
  // is a program's mistake, so it gets JSON.
  const wantsPage = (c: Context<AppEnv>) =>
    !c.req.path.startsWith("/api/") &&
    !c.req.path.startsWith("/.well-known/") &&
    (c.req.header("accept") ?? "text/html").includes("text/html");
  app.notFound((c) =>
    wantsPage(c)
      ? errorPage(c, "not_found", 404, { reference: currentRequestId() ?? undefined })
      : c.json({ error: "NOT_FOUND" }, 404),
  );
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    reportError(c.env, error, { route: routePath(c, -1), method: c.req.method }, deps.fetch);
    const requestId = currentRequestId() ?? undefined;
    if (!wantsPage(c)) {
      return c.json(
        { error: "INTERNAL", message: "Something went wrong. Please try again.", requestId },
        500,
      );
    }
    return errorPage(c, "server_error", 500, { reference: requestId });
  });

  return app;
}

/**
 * Cookie-authenticated POSTs must come from a trusted origin (CSRF guard). Browsers
 * always send Origin on cross-origin and same-origin POSTs made with fetch.
 */
function sameSiteRequest(c: Context<AppEnv>): boolean {
  return isTrustedOrigin(c.env, c.req.header("origin"));
}

function slugId(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Pull a safe client id slug from an oauth_query string or object. */
function clientIdFromOAuthQuery(raw: unknown): string | null {
  if (typeof raw === "string" && raw) {
    try {
      const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
      const id = params.get("client_id");
      return id ? slugId(id) || null : null;
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === "object" && "client_id" in raw) {
    const id = (raw as { client_id?: unknown }).client_id;
    return typeof id === "string" ? slugId(id) || null : null;
  }
  return null;
}

/** The OIDC endpoints exist only when the plugin is on, so the static Auth type lacks them. */
function oidcApi(auth: Auth) {
  return auth as unknown as Parameters<typeof oauthProviderOpenIdConfigMetadata>[0] &
    Parameters<typeof oauthProviderAuthServerMetadata>[0];
}

async function readJson<T>(c: Context<AppEnv>): Promise<Partial<T>> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? (body as Partial<T>) : {};
  } catch {
    return {};
  }
}

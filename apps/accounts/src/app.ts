import { SEND_CODE_PATH, waysOn } from "./sign-in-ways";
import { readOnce } from "./read-once";
import { APP_GIT_SHA } from "./app-version";
import { olderSecrets, withCurrentSignatures } from "./secrets";
import { type AccessStore, neonAccessStore, signupMode } from "./access";
import { type AnalyticsQuery, neonAnalyticsQuery, registerAnalyticsApi } from "./analytics-api";
import {
  type AnalyticsStore,
  neonAnalyticsStore,
  normalizeGa4Id,
  parseFirstPartyEvent,
  recordFirstParty,
} from "./first-party-analytics";
import { cookiePrefix, type Auth, createAuth } from "./auth";
import { type AuthErrorCopy, errorCopy } from "./error-copy";
import { type Context, Hono } from "hono";
import type { Env } from "./env";
import { HTTPException } from "hono/http-exception";
import { type KeyStore, neonKeyStore } from "./keys";
import { type LinkStore, neonLinkStore } from "./links";
import { type MfaStore, neonMfaStore, factorsFor, resolveMfa, withholdWhenBlocked } from "./mfa";
import { type Notice, liveNotices } from "./platform";
import { RATE_LIMITS, clientIp, edgeAllows, hitRateLimit } from "./rate-limit";
import type { Shared } from "./routes/context";
import { type Sql, connect } from "./db";
import { appNameFor } from "./apps";
import * as authPages from "./pages/auth";
import {
  background,
  currentRequestId,
  log,
  reportError,
  requestIdFrom,
  withRequestContext,
} from "./observability";
import { checkHealth } from "./health";
import { cors } from "hono/cors";
import { currentViewAs } from "./admin/view-as";
import { deliverWebhooks, webhooksDue } from "./developer/webhooks";
import { emailEnabled } from "./email";
import { isTrustedOrigin, safeRedirect } from "./origins";
import { launcherFor, registerLauncherApi } from "./routes/launcher-api";
import { loadViewer } from "./viewer";
import { readJson, sameSiteRequest } from "./lib/http";
import { inLanguage } from "./i18n";
import { chosenTheme } from "./theme";
import { registerMcp } from "./mcp/routes";
import { withMcpCaller } from "./mcp/identity";
import { chosenLanguage, languagesOn } from "./i18n/choose";
import { registerAccountApi } from "./routes/account-api";
import { registerAccountPages } from "./routes/account";
import { registerAdminPages } from "./routes/admin-pages";
import { registerAdminRoutes } from "./admin";
import { registerAssets } from "./routes/assets";
import { registerAuthApi } from "./routes/auth-api";
import { registerMeApi } from "./routes/me-api";
import { registerOrgApi } from "./orgs/portal";
import { registerOrgPages } from "./routes/org";
import { registerScim } from "./orgs/scim";
import { registerSessionApi } from "./routes/session-api";
import { registerSignInPages } from "./routes/sign-in-pages";
import { routePath } from "hono/route";
import { secureHeaders } from "hono/secure-headers";
import { toHtml } from "./ui/document";
import { tooMany } from "./routes/respond";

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
export function createApp(overrides: Partial<Deps> = {}) {
  const given: Deps = { ...defaultDeps, ...overrides };
  // Only a request the MCP server built in this process is treated differently. See mcp/identity.
  const deps: Deps = { ...given, auth: (env) => withMcpCaller(given.auth(env)) };
  const app = new Hono<AppEnv>();

  /**
   * Permissions for the signed-in person, with the strong sign-in policy applied: a required
   * account past its grace period with no second step gets no roles or permissions here.
   */
  async function selfAccess(env: Env, user: { id: string; email: string; role?: string | null }) {
    const ctx = await deps.auth(env).$context;
    const [raw, factors] = await Promise.all([
      deps.access(env).effectivePermissions(user.id, {
        email: user.email,
      }),
      factorsFor(ctx, user.id),
    ]);
    const mfa = await resolveMfa({ ctx, mfa: deps.mfa(env) }, user.id, raw, new Date(), factors);
    return { effective: withholdWhenBlocked(raw, mfa), mfa };
  }

  async function sendWaitingWebhooks(env: Env) {
    const sql = deps.sql(env);
    if (!(await webhooksDue(sql))) return;
    await deliverWebhooks({ sql, env, access: deps.access(env), fetch: deps.fetch });
  }

  // Read once per page, before it is drawn, so the pages themselves stay synchronous.
  const noticesByRequest = new WeakMap<Request, Notice[]>();
  const authContext = (c: Context<AppEnv>, redirect: string): authPages.AuthContext => {
    const ids = analyticsIds(c.env);
    const cookieDomain = (c.env.COOKIE_DOMAIN ?? "").replace(/^\./, "");
    // Coming back here must not bring back an address on a site we do not trust.
    const { searchParams } = new URL(c.req.url);
    for (const [name, value] of [...searchParams]) {
      if (/^(\w+:|[\\/]{2})/.test(value) && !safeRedirect(c.env, value, ""))
        searchParams.delete(name);
    }
    return {
      site: {
        origin: c.env.ACCOUNTS_URL,
        path: c.req.path,
        here: searchParams.size ? `${c.req.path}?${searchParams}` : c.req.path,
        languages: languagesOn(c.env),
        theme: chosenTheme(c),
        privacyUrl: c.env.PRIVACY_URL || "https://lifesmartfinance.com/privacy",
        statusUrl: c.env.STATUS_URL || undefined,
        termsUrl: c.env.TERMS_URL,
        ga4: ids.ga4 || undefined,
        cfBeacon: ids.cfBeacon || undefined,
        consentDomain: cookieDomain ? `.${cookieDomain}` : undefined,
        notices: noticesByRequest.get(c.req.raw),
      },
      redirect,
      appName: appNameFor(redirect, c.req.query("client_id")),
      ...waysOn(c.env),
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
  const shared: Shared = {
    deps,
    site: (c) => authContext(c, "").site,
    send,
    errorPage,
    selfAccess,
    launcher: launcherFor({ deps, selfAccess }),
    viewer: loadViewer({ deps, selfAccess }),
    authContext,
  };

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
      await inLanguage(chosenLanguage(c), () => (c.req.method === "GET" ? readOnce(next) : next()));
      c.res.headers.set("x-request-id", requestId);
      // A change may have written webhook events. Send them now instead of on the next cron.
      if (c.req.method !== "GET" || c.req.path === "/sign-out") {
        background("webhooks", sendWaitingWebhooks(c.env));
      }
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
    // Emails style themselves inline, so the preview of one is the only page that may, and it may
    // do nothing else.
    const emailPreview = /^\/admin\/templates\/[^/]+\/frame$/.test(c.req.path);
    return secureHeaders({
      contentSecurityPolicy: emailPreview
        ? {
            defaultSrc: ["'none'"],
            styleSrc: ["'unsafe-inline'"],
            imgSrc: ["'self'", "https:"],
            frameAncestors: ["'self'"],
          }
        : {
            defaultSrc: ["'self'"],
            baseUri: ["'none'"],
            objectSrc: ["'none'"],
            scriptSrc,
            styleSrc: ["'self'"],
            // Profile photos can be a web address, so images may come from any secure site.
            imgSrc: ["'self'", "data:", "blob:", "https:"],
            connectSrc,
            formAction: [
              "'self'",
              "https://accounts.google.com",
              "https://login.microsoftonline.com",
            ],
            frameSrc: ["'self'"],
            frameAncestors: ["'none'"],
            reportUri: "/api/csp-report",
          },
      xFrameOptions: emailPreview ? "SAMEORIGIN" : "DENY",
      strictTransportSecurity: "max-age=31536000; includeSubDomains",
      permissionsPolicy: {
        accelerometer: [],
        camera: [],
        geolocation: [],
        gyroscope: [],
        magnetometer: [],
        microphone: [],
        payment: [],
        usb: [],
      },
    })(c, next);
  });

  // What browsers refused to load. Only the rule and the host: a full address can carry a token.
  app.post("/api/csp-report", async (c) => {
    if (await edgeAllows(c.env, c.req.raw.headers, "csp")) {
      const text = (await c.req.text().catch(() => "")).slice(0, 10_000);
      try {
        const report = (JSON.parse(text) as Record<string, Record<string, unknown>>)["csp-report"]!;
        const blocked = String(report["blocked-uri"] ?? "");
        log("warn", "csp.blocked", {
          directive: String(report["effective-directive"] ?? report["violated-directive"]).slice(
            0,
            60,
          ),
          blocked: URL.canParse(blocked) ? new URL(blocked).host : blocked.slice(0, 20),
          page: URL.canParse(String(report["document-uri"]))
            ? new URL(String(report["document-uri"])).pathname.replace(/[^/]{16,}/g, ":id")
            : undefined,
        });
      } catch {
        // Extensions and scanners post all sorts here.
      }
    }
    return c.body(null, 204);
  });

  // While a secret is being replaced, cookies signed with the one before still count.
  app.use("*", async (c, next) => {
    const cookies = c.req.header("cookie");
    if (cookies && olderSecrets(c.env).length) {
      const headers = new Headers(c.req.raw.headers);
      const signed = await withCurrentSignatures(c.env, cookiePrefix(c.env), cookies);
      headers.set("cookie", signed);
      if (signed !== cookies) c.req.raw = new Request(c.req.raw, { headers });
    }
    return next();
  });

  // Credentialed CORS for every trusted app origin, on the API only.
  app.use("/api/*", async (c, next) =>
    cors({
      origin: (origin) => (isTrustedOrigin(c.env, origin) ? origin : null),
      credentials: true,
      allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
      allowHeaders: ["content-type"],
      maxAge: 600,
    })(c, next),
  );

  // Someone looking at another person's account can read it and nothing else. Their own account
  // is off limits meanwhile too, so a click never changes something they did not mean.
  app.use("/api/*", async (c, next) => {
    const path = c.req.path;
    if (
      ["GET", "HEAD", "OPTIONS"].includes(c.req.method) ||
      !/^\/api\/(me|profile|auth|orgs)\//.test(path) ||
      path === "/api/auth/sign-out" ||
      path.startsWith("/api/me/step-up") ||
      !c.req.header("cookie")
    ) {
      return next();
    }
    const found = await deps.auth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (found && (await currentViewAs(deps.sql(c.env), found.session, found.user.id))) {
      const message = "You are viewing someone else's account. Stop viewing to make changes.";
      return c.json({ error: "READ_ONLY", code: "READ_ONLY", message }, 403);
    }
    return next();
  });

  // Liveness: the Worker answers. Readiness: it can sign someone in. Names only, because this is
  // public; staff see the reasons at /api/admin/system.
  app.get("/api/health", (c) => {
    c.header("cache-control", "no-store");
    return c.json({ ok: true, service: "accounts", commit: APP_GIT_SHA || null });
  });
  app.get("/api/health/ready", async (c) => {
    c.header("cache-control", "no-store");
    const { ok, checks } = await checkHealth(c.env, deps.sql(c.env));
    return c.json(
      { ok, service: "accounts", checks: checks.map((k) => ({ name: k.name, ok: k.ok })) },
      ok ? 200 : 503,
    );
  });

  for (const [path, bucket] of [
    ["/api/analytics", "analytics"],
    ["/api/invite-request", "invite-request"],
    ["/api/auth/sign-in/*", "sign-in"],
    [`/api/auth${SEND_CODE_PATH}`, "sign-in-code"],
    ["/api/sign-in/ways", "sign-in-ways"],
    ["/api/sso/start", "sign-in"],
    ["/api/auth/sign-up/*", "sign-up"],
    ["/api/auth/request-password-reset", "password-reset"],
    ["/api/keys/introspect", "introspect"],
  ] as const) {
    app.post(path, async (c, next) => {
      if (!(await edgeAllows(c.env, c.req.raw.headers, bucket))) return tooMany(c, 60);
      await next();
    });
  }
  app.post(`/api/auth${SEND_CODE_PATH}`, async (c, next) => {
    const sql = deps.sql(c.env);
    const ip = await hitRateLimit(sql, RATE_LIMITS.signInCodeIp, clientIp(c.req.raw.headers));
    if (!ip.ok) return tooMany(c, ip.retryAfterSec);
    const body = (await c.req.raw
      .clone()
      .json()
      .catch(() => null)) as { email?: unknown; type?: unknown } | null;
    if (body?.type !== "sign-in" || typeof body.email !== "string") {
      return c.json({ error: "BAD_REQUEST" }, 400);
    }
    const perEmail = await hitRateLimit(sql, RATE_LIMITS.signInCodeEmail, body.email);
    // The same for every address, so it says nothing about who has an account.
    if (!perEmail.ok) return tooMany(c, perEmail.retryAfterSec);
    await next();
  });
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

  registerSessionApi(app, shared);
  registerAuthApi(app, shared);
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
  registerMeApi(app, shared);
  registerLauncherApi(app, shared);

  app.use("*", async (c, next) => {
    if (c.req.method === "GET" && !/^\/(api|assets|brand|health)|\.\w+$/.test(c.req.path)) {
      noticesByRequest.set(c.req.raw, await liveNotices(deps.sql(c.env)));
    }
    return next();
  });
  registerSignInPages(app, shared);
  registerAccountApi(app, shared);
  registerAccountPages(app, shared);
  registerAdminPages(app, shared);
  registerOrgApi(app, shared);
  registerScim(app, shared);
  registerOrgPages(app, shared);
  registerMcp(app, shared);
  registerAssets(app, shared);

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

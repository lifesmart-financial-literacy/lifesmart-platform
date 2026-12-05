/**
 * analytics.lifesmartfinance.com: Worker entry. JSON API under /api, the React UI from static
 * assets for everything else. Every data route needs a session with `analytics.view`.
 */
import { Hono } from "hono";
import { APP_VERSION_TITLE } from "./app-version";
import {
  devBypass,
  finishLogin,
  logout,
  readSessionDetailed,
  ssoConfigured,
  startLogin,
  type Session,
} from "./auth";
import { probeAppConnections } from "./app-apis";
import { APPS, appById, parseRange, resolveApps } from "./config";
import { appDetail, appFocus, FocusInputError, overview, sourceModes } from "./data";
import type { Env } from "./env";
import type { MeResponse } from "./types";

type Vars = { session: Session };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex, nofollow",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

app.use("*", async (c, next) => {
  await next();
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
});

app.get("/api/health", (c) =>
  c.json({ ok: true, service: "analytics", version: APP_VERSION_TITLE }),
);

app.get("/api/me", async (c) => {
  const { session, setCookie } = await readSessionDetailed(c.env, c.req.raw);
  const body: MeResponse = {
    signedIn: Boolean(session),
    allowed: Boolean(session?.allowed),
    ...(session ? { name: session.name, email: session.email } : {}),
    env: c.env.APP_ENV || "production",
    version: APP_VERSION_TITLE,
    ssoConfigured: ssoConfigured(c.env) || devBypass(c.env, new URL(c.req.url)),
  };
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (setCookie) headers["set-cookie"] = setCookie;
  return c.json(body, 200, headers);
});

app.get("/api/auth/login", async (c) => {
  if (!ssoConfigured(c.env)) return c.redirect("/?error=sso_not_configured");
  return startLogin(c.env, new URL(c.req.url));
});
app.get("/api/auth/callback/lifesmart", async (c) => {
  if (!ssoConfigured(c.env)) return c.redirect("/?error=sso_not_configured");
  return finishLogin(c.env, c.req.raw);
});
app.post("/api/auth/logout", (c) => logout(new URL(c.req.url)));

// Local/preview only. Production does not set APP_API_CHECK_TOKEN, so this
// is the same 404 as any other unknown /api route. `npm run check:app-apis`
// passes a one-time token into `wrangler dev --remote` and sends it as a header.
app.get("/api/ops/app-api-check", async (c) => {
  const expected = c.env.APP_API_CHECK_TOKEN?.trim() ?? "";
  const presented = c.req.header("x-app-api-check")?.trim() ?? "";
  if (!expected || !tokenMatches(expected, presented)) {
    return c.json({ error: "not_found" }, 404);
  }
  const apps = resolveApps(c.env.GA4_PROPERTY_OVERRIDES);
  const rows = await probeAppConnections(c.env, apps);
  return c.json(
    {
      service: "analytics",
      env: c.env.APP_ENV || "production",
      apps: rows.map((row) => ({
        app: row.app,
        name: row.name,
        keyPresent: row.keyPresent,
        secretName: row.secretName,
        healthStatus: row.healthStatus,
        ...(row.healthError ? { healthError: row.healthError } : {}),
        summaryStatus: row.summary.status,
        ...(row.summary.statusCode !== undefined ? { summaryHttp: row.summary.statusCode } : {}),
        ...(row.summary.message ? { message: row.summary.message } : {}),
        metricNames: row.summary.metrics ? Object.keys(row.summary.metrics) : [],
      })),
    },
    200,
    { "cache-control": "no-store" },
  );
});

function tokenMatches(expected: string, presented: string): boolean {
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(presented);
  const len = Math.max(a.length, b.length);
  let diff = a.length === b.length ? 0 : 1;
  for (let i = 0; i < len; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

// Everything below needs an allowed session. Access is recomputed from the
// permissions claim on every request; the claim itself refreshes within 5 minutes.
app.use("/api/data/*", async (c, next) => {
  const { session, setCookie } = await readSessionDetailed(c.env, c.req.raw);
  if (!session) return c.json({ error: "sign_in_required" }, 401, { "cache-control": "no-store" });
  if (!session.allowed) return c.json({ error: "no_access" }, 403, { "cache-control": "no-store" });
  c.set("session", session);
  await next();
  // Aggregates only, but still per-signed-in-viewer: never let a shared cache keep them.
  c.res.headers.set("cache-control", "private, max-age=60");
  c.res.headers.set("vary", "cookie");
  if (setCookie) c.res.headers.append("set-cookie", setCookie);
});

app.get("/api/data/apps", (c) =>
  c.json({
    apps: resolveApps(c.env.GA4_PROPERTY_OVERRIDES).map((a) => ({
      id: a.id,
      name: a.name,
      tagline: a.tagline,
      url: a.url,
      color: a.color,
      hasGa4: Boolean(a.ga4),
    })),
    sources: sourceModes(c.env, resolveApps(c.env.GA4_PROPERTY_OVERRIDES)),
  }),
);

app.get("/api/data/overview", async (c) => {
  const range = parseRange(c.req.query("range"));
  const body = await overview(range, {
    env: c.env,
    apps: resolveApps(c.env.GA4_PROPERTY_OVERRIDES),
    ctx: c.executionCtx,
    refresh: c.req.query("refresh") === "1",
  });
  return c.json(body);
});

app.get("/api/data/apps/:id/focus", async (c) => {
  const kind = c.req.query("kind");
  const key = c.req.query("key") ?? "";
  if (kind !== "page" && kind !== "event") return c.json({ error: "bad_focus" }, 400);
  const apps = resolveApps(c.env.GA4_PROPERTY_OVERRIDES);
  const base = appById(c.req.param("id"));
  const cfg = base && apps.find((a) => a.id === base.id);
  if (!cfg) return c.json({ error: "unknown_app" }, 404);
  if (!cfg.ga4) return c.json({ error: "no_ga4" }, 404);
  const range = parseRange(c.req.query("range"));
  try {
    return c.json(
      await appFocus(cfg, range, kind, key, {
        env: c.env,
        apps,
        ctx: c.executionCtx,
        refresh: c.req.query("refresh") === "1",
      }),
    );
  } catch (err) {
    if (err instanceof FocusInputError) return c.json({ error: "bad_focus" }, 400);
    throw err;
  }
});

app.get("/api/data/apps/:id", async (c) => {
  const apps = resolveApps(c.env.GA4_PROPERTY_OVERRIDES);
  const base = appById(c.req.param("id"));
  const cfg = base && apps.find((a) => a.id === base.id);
  if (!cfg) return c.json({ error: "unknown_app" }, 404);
  const range = parseRange(c.req.query("range"));
  return c.json(
    await appDetail(cfg, range, {
      env: c.env,
      apps,
      ctx: c.executionCtx,
      refresh: c.req.query("refresh") === "1",
    }),
  );
});

app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

app.onError((err, c) => {
  console.error("analytics error:", err instanceof Error ? err.message : "unknown");
  return c.json({ error: "server_error" }, 500);
});

// Static UI (single-page app). Assets handle their own 404 → index.html fallback.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
export { APPS };

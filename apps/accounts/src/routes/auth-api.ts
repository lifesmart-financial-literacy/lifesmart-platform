// Better Auth's own endpoints with OIDC discovery in front, and what other servers call.
import type { App, Shared } from "./context";
import { type Auth, oidcEnabled } from "../auth";
import { registerBillingWebhook } from "../billing/routes";
import { background } from "../observability";
import { clientIp, hitRateLimit } from "../rate-limit";
import { connectionIdIn, noteSsoFailure } from "../orgs/connections";
import { introspectKey, verifyIntrospectCaller } from "../keys";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { openSessions, sessionAdapter } from "../sessions";
import { recordFirstParty } from "../first-party-analytics";
import { shouldUpdateEmailStatus, statusFromResendEvent, verifyResendWebhook } from "../email";
import { slugId } from "./respond";

export function registerAuthApi(app: App, shared: Shared) {
  const { deps, selfAccess } = shared;
  // Resend delivery events (no cookie; verified with RESEND_WEBHOOK_SECRET).
  app.post("/api/webhooks/resend", async (c) => {
    const secret = c.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret) return c.json({ error: "WEBHOOK_DISABLED" }, 503);
    const body = await c.req.text();
    if (!(await verifyResendWebhook(secret, c.req.raw.headers, body))) {
      return c.json({ error: "INVALID_SIGNATURE" }, 401);
    }
    let payload: {
      type?: unknown;
      data?: { email_id?: unknown; emailId?: unknown; bounce?: { type?: string } };
    } = {};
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
    // A mailbox that is only full for now is worth trying again. One that does not exist is not.
    const lasting = payload.data?.bounce?.type?.toLowerCase() !== "transient";
    if (next === "complained" || (next === "bounced" && lasting)) {
      await deps
        .sql(c.env)
        .query(
          `INSERT INTO email_suppression (email, reason) VALUES (lower($1), $2) ON CONFLICT DO NOTHING`,
          [row.toEmail, next],
        );
    }
    return c.json({ ok: true });
  });

  registerBillingWebhook(app, shared);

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
    // An app is about to be told who this is, so their organisation's rules are checked first.
    if (path.endsWith("/oauth2/authorize")) {
      const auth = deps.auth(c.env);
      const found = await auth.api.getSession({ headers: c.req.raw.headers });
      if (found) {
        const { effective } = await selfAccess(c.env, found.user);
        const { live } = await openSessions(await sessionAdapter(auth), found.user, effective, {
          id: found.session.id,
          headers: c.req.raw.headers,
        });
        if (!live.some((row) => row.id === found.session.id)) {
          return c.redirect(`/sign-in?redirect=${encodeURIComponent(c.req.url)}`);
        }
      }
    }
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

    // Keep why an organisation's own sign-in failed where its admins can see it.
    const connection = connectionIdIn(path.replace("/api/auth", ""));
    if (connection) {
      const went = res.headers.get("location");
      const query = went ? new URL(went, c.env.ACCOUNTS_URL).searchParams : null;
      const reason = query?.get("error_description") ?? query?.get("error");
      if (reason || res.status >= 400) {
        background(
          "sso-failure",
          noteSsoFailure(
            { sql: deps.sql(c.env), access: deps.access(c.env) },
            connection,
            (reason ?? `Refused (${res.status})`).replace(/_/g, " "),
            clientIp(c.req.raw.headers),
          ),
        );
      }
    }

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

  // Central key introspection (server-to-server). Never returns plaintext.
  app.post("/api/keys/introspect", async (c) => {
    c.header("cache-control", "no-store");
    const gate = verifyIntrospectCaller(c.req.raw.headers, c.env.KEYS_INTROSPECT_SECRET);
    if (gate === "disabled") return c.json({ error: "introspect_disabled" }, 503);
    if (gate === "unauthorized") return c.json({ error: "unauthorized" }, 401);
    let body: { token?: unknown; app?: unknown; ip?: unknown; endpoint?: unknown } = {};
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token) return c.json({ active: false });
    const expectedApp = typeof body.app === "string" ? body.app.trim() : undefined;
    const text = (v: unknown, max: number) =>
      typeof v === "string" ? v.trim().slice(0, max) || null : null;
    const result = await introspectKey(deps.keys(c.env), token, {
      expectedApp,
      ip: text(body.ip, 45),
      // A path and a method only: query strings can carry personal data.
      endpoint: text(body.endpoint, 120)?.split("?")[0] ?? null,
      hit: (keyId, max) =>
        hitRateLimit(deps.sql(c.env), { scope: "api-key", max, windowSec: 60 }, keyId),
    });
    return c.json(result);
  });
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

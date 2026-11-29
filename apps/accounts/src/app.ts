import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import type { Auth } from "./auth";
import { createAuth, oidcEnabled } from "./auth";
import { emailEnabled } from "./email";
import type { Env } from "./env";
import {
  createCustomToken,
  createFirebaseUser,
  lookupUidByEmail,
  serviceAccounts,
} from "./firebase/serviceAccount";
import type { LinkStore } from "./links";
import { neonLinkStore } from "./links";
import { isTrustedOrigin, safeRedirect } from "./origins";
import { CLIENT_JS, page } from "./pages";

export interface Deps {
  auth: (env: Env) => Auth;
  links: (env: Env) => LinkStore;
  fetch: typeof fetch;
}

const defaultDeps: Deps = {
  auth: (env) => createAuth(env),
  links: (env) => neonLinkStore(env),
  fetch: (...args) => fetch(...args),
};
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
}

export function createApp(overrides: Partial<Deps> = {}) {
  const deps: Deps = { ...defaultDeps, ...overrides };
  const app = new Hono<AppEnv>();

  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
        formAction: ["'self'", "https://accounts.google.com"],
        frameAncestors: ["'none'"],
      },
    }),
  );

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

  app.get("/api/health", (c) => c.json({ ok: true, service: "accounts" }));

  app.get("/api/session", async (c) => {
    c.header("cache-control", "no-store");
    const session = await deps.auth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json<SessionResponse>({ authenticated: false, user: null, expiresAt: null }, 401);
    }
    const u = session.user;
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

    const session = await deps.auth(c.env).api.getSession({ headers: c.req.raw.headers });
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
          console.error("firebase user create failed", {
            projectId,
            message: error instanceof Error ? error.message : "unknown",
          });
        }
      }
    }
    if (!uid) uid = await links.put(user.id, projectId, user.id);

    const token = await createCustomToken(sa, uid, { lifesmart_user_id: user.id });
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

  app.on(["GET", "POST"], "/api/auth/*", (c) => deps.auth(c.env).handler(c.req.raw));

  // Pages. `redirect` is validated against the same origin policy as CORS.
  const pageRoute =
    (kind: "sign-in" | "sign-up" | "sign-out" | "forgot-password") => (c: Context<AppEnv>) => {
      const redirect = safeRedirect(
        c.env,
        c.req.query("redirect"),
        new URL("/", c.env.ACCOUNTS_URL).toString(),
      );
      const google = Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
      c.header("cache-control", "no-store");
      return c.html(page(kind, { redirect, google, mail: emailEnabled(c.env) }));
    };
  app.get("/sign-in", pageRoute("sign-in"));
  app.get("/sign-up", pageRoute("sign-up"));
  app.get("/sign-out", pageRoute("sign-out"));
  // Password reset (only when email is configured).
  app.get("/forgot-password", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    return pageRoute("forgot-password")(c);
  });
  app.get("/reset-password", (c) => {
    if (!emailEnabled(c.env)) return c.redirect("/sign-in");
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    const token = c.req.query("error") ? "" : (c.req.query("token") ?? "");
    return c.html(page("reset-password", { redirect: "", google: false, token }));
  });
  // OIDC consent. First-party clients skip it; a client registered without skip_consent lands here.
  app.get("/consent", (c) => {
    if (!oidcEnabled(c.env)) return c.notFound();
    c.header("cache-control", "no-store");
    return c.html(
      page("consent", { redirect: "", google: false, client: c.req.query("client_id") ?? "" }),
    );
  });
  app.get("/", async (c) => {
    const session = await deps.auth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.redirect("/sign-in");
    c.header("cache-control", "no-store");
    return c.html(
      page("account", {
        redirect: "",
        google: false,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
        mail: emailEnabled(c.env),
      }),
    );
  });
  app.get("/assets/accounts.js", (c) => {
    c.header("content-type", "text/javascript; charset=utf-8");
    c.header("cache-control", "public, max-age=300");
    return c.body(CLIENT_JS);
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

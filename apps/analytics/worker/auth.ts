/**
 * Sign-in with LifeSmart accounts (OIDC authorization code + PKCE, client_secret_basic).
 * The dashboard has no user table: after the callback it keeps a short signed session cookie
 * with the person's name, email and whether they hold the required permission. Only people
 * whose effective permissions include `analytics.view` (Admin and Leadership by default) get in.
 */
import { SignJWT, createRemoteJWKSet, jwtVerify } from "jose";
import type { Env } from "./env";

export const SESSION_COOKIE = "ls_analytics_session";
export const FLOW_COOKIE = "ls_analytics_oidc";
export const SESSION_HOURS = 8;
export const CALLBACK_PATH = "/api/auth/callback/lifesmart";
export const DEFAULT_PERMISSION = "analytics.view";

export interface Session {
  sub: string;
  name: string;
  email: string;
  allowed: boolean;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

export function ssoConfigured(env: Env): boolean {
  return Boolean(
    env.LIFESMART_SSO_ISSUER?.startsWith("https://") &&
    env.LIFESMART_SSO_CLIENT_ID?.trim() &&
    env.LIFESMART_SSO_CLIENT_SECRET?.trim() &&
    (env.SESSION_SECRET?.length ?? 0) >= 32,
  );
}

/**
 * Local-only bypass: AUTH_MODE=dev plus either a localhost host, or APP_ENV=development.
 * Wrangler remaps custom_domain routes to the production hostname locally, so the
 * APP_ENV check is required for `wrangler dev`. Never set AUTH_MODE=dev on staging
 * or production Workers.
 */
export function devBypass(env: Env, url: URL): boolean {
  if (env.AUTH_MODE !== "dev") return false;
  const host = url.hostname;
  if (host === "localhost" || host === "127.0.0.1") return true;
  return (env.APP_ENV || "").toLowerCase() === "development";
}

const discoveryCache = new Map<string, { at: number; doc: Discovery }>();
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function discover(
  issuer: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Discovery> {
  const hit = discoveryCache.get(issuer);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.doc;
  const res = await fetchImpl(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status})`);
  const doc = (await res.json()) as Discovery;
  discoveryCache.set(issuer, { at: Date.now(), doc });
  return doc;
}

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(n = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
}

export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/api/"))
    return "/";
  return next.slice(0, 200);
}

export function cookie(name: string, value: string, maxAge: number, secure: boolean): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** Step 1: redirect to accounts with state, nonce and a PKCE challenge kept in a signed cookie. */
export async function startLogin(
  env: Env,
  url: URL,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const doc = await discover(env.LIFESMART_SSO_ISSUER, fetchImpl);
  const state = randomString();
  const nonce = randomString();
  const verifier = randomString(48);
  const next = safeNext(url.searchParams.get("next"));
  const flow = await new SignJWT({ state, nonce, verifier, next })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(key(env.SESSION_SECRET!));
  const authorize = new URL(doc.authorization_endpoint);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: env.LIFESMART_SSO_CLIENT_ID!,
    redirect_uri: `${url.origin}${CALLBACK_PATH}`,
    scope: "openid profile email permissions",
    state,
    nonce,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      location: authorize.toString(),
      "set-cookie": cookie(FLOW_COOKIE, flow, 600, url.protocol === "https:"),
      "cache-control": "no-store",
    },
  });
}

export interface Claims {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  permissions?: unknown;
}

/** Decide access from accounts claims. Unverified emails are refused outright. */
export function sessionFromClaims(claims: Claims, required = DEFAULT_PERMISSION): Session | null {
  if (typeof claims.sub !== "string" || !claims.sub) return null;
  if (typeof claims.email !== "string" || claims.email_verified !== true) return null;
  const perms = Array.isArray(claims.permissions)
    ? claims.permissions.filter((p): p is string => typeof p === "string")
    : [];
  const email = claims.email.trim().toLowerCase();
  const name =
    typeof claims.name === "string" && claims.name.trim()
      ? claims.name.trim().slice(0, 80)
      : email.split("@")[0]!;
  return { sub: claims.sub, email, name, allowed: perms.includes(required) };
}

/** Step 2: verify state, swap the code, verify the ID token, read permissions, set the session. */
export async function finishLogin(
  env: Env,
  request: Request,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const secure = url.protocol === "https:";
  const fail = (reason: string) =>
    new Response(null, {
      status: 302,
      headers: {
        location: `/?error=${reason}`,
        "set-cookie": cookie(FLOW_COOKIE, "", 0, secure),
        "cache-control": "no-store",
      },
    });
  if (url.searchParams.get("error")) return fail("sign_in_cancelled");
  const raw = readCookie(request.headers.get("cookie"), FLOW_COOKIE);
  if (!raw) return fail("sign_in_expired");
  let flow: { state: string; nonce: string; verifier: string; next: string };
  try {
    flow = (await jwtVerify(raw, key(env.SESSION_SECRET!), { algorithms: ["HS256"] }))
      .payload as typeof flow;
  } catch {
    return fail("sign_in_expired");
  }
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== flow.state) return fail("sign_in_failed");

  const doc = await discover(env.LIFESMART_SSO_ISSUER, fetchImpl);
  const tokenRes = await fetchImpl(doc.token_endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${btoa(`${encodeURIComponent(env.LIFESMART_SSO_CLIENT_ID!)}:${encodeURIComponent(env.LIFESMART_SSO_CLIENT_SECRET!)}`)}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${url.origin}${CALLBACK_PATH}`,
      code_verifier: flow.verifier,
    }),
  });
  if (!tokenRes.ok) return fail("sign_in_failed");
  const tokens = (await tokenRes.json()) as { id_token?: string; access_token?: string };
  if (!tokens.id_token) return fail("sign_in_failed");

  let jwks = jwksCache.get(doc.jwks_uri);
  if (!jwks) jwksCache.set(doc.jwks_uri, (jwks = createRemoteJWKSet(new URL(doc.jwks_uri))));
  let idClaims: Claims & { nonce?: unknown };
  try {
    idClaims = (
      await jwtVerify(tokens.id_token, jwks, {
        issuer: doc.issuer,
        audience: env.LIFESMART_SSO_CLIENT_ID!,
      })
    ).payload as typeof idClaims;
  } catch {
    return fail("sign_in_failed");
  }
  if (idClaims.nonce !== flow.nonce) return fail("sign_in_failed");

  // UserInfo carries the freshest permissions; fall back to the ID token's claims.
  let claims: Claims = idClaims;
  const userinfo =
    doc.userinfo_endpoint ?? `${env.LIFESMART_SSO_ISSUER.replace(/\/$/, "")}/oauth2/userinfo`;
  if (tokens.access_token) {
    const res = await fetchImpl(userinfo, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    if (res.ok) {
      const info = (await res.json()) as Claims;
      if (info.sub === idClaims.sub) claims = { ...idClaims, ...info };
    }
  }
  const session = sessionFromClaims(claims, env.REQUIRED_PERMISSION || DEFAULT_PERMISSION);
  if (!session) return fail("email_not_confirmed");
  const jwt = await new SignJWT({ ...session })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(key(env.SESSION_SECRET!));
  const headers = new Headers({
    location: session.allowed ? flow.next : "/?error=no_access",
    "cache-control": "no-store",
  });
  headers.append("set-cookie", cookie(SESSION_COOKIE, jwt, SESSION_HOURS * 3600, secure));
  headers.append("set-cookie", cookie(FLOW_COOKIE, "", 0, secure));
  return new Response(null, { status: 302, headers });
}

export async function readSession(env: Env, request: Request): Promise<Session | null> {
  const url = new URL(request.url);
  if (devBypass(env, url))
    return { sub: "dev", name: "Local developer", email: "dev@localhost", allowed: true };
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return null;
  const raw = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, key(env.SESSION_SECRET), { algorithms: ["HS256"] });
    const s = payload as unknown as Session;
    return typeof s.sub === "string" && typeof s.email === "string"
      ? { sub: s.sub, email: s.email, name: String(s.name ?? ""), allowed: s.allowed === true }
      : null;
  } catch {
    return null;
  }
}

export function logout(url: URL): Response {
  return new Response(null, {
    status: 302,
    headers: {
      location: "/?signed_out=1",
      "set-cookie": cookie(SESSION_COOKIE, "", 0, url.protocol === "https:"),
      "cache-control": "no-store",
    },
  });
}

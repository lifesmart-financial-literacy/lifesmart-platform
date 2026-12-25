/**
 * Server SDK for LifeSmart single sign-on. Uses only web standards, so it runs on Workers and on
 * Node 20 or newer. Guide: docs/developers/README.md.
 */
import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";
import type { JWTPayload } from "jose";
import createClient from "openapi-fetch";
import type { components, paths } from "./api.js";

export type { components, paths };

export const ACCOUNTS_URLS = {
  production: "https://accounts.lifesmartfinance.com",
  staging: "https://staging-accounts.lifesmartfinance.com",
} as const;

export interface Organisation {
  id: string;
  slug: string;
  name: string;
  kind?: string;
  role: string | null;
  /** A LifeSmart person looking at this organisation to help it. */
  support?: boolean;
}

/** Who is asking, however they signed in. Everything else in this package works on this. */
export interface Account {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  image: string | null;
  /** `employee` works at LifeSmart. `external` belongs to an organisation. */
  principal: "employee" | "external";
  permissions: string[];
  organisation: Organisation | null;
  /** Ids of the tools this person can open for their organisation. */
  tools: string[];
  /** Matches the `sid` of a sign-out message. Only known for OIDC sign-ins. */
  sessionId: string | null;
  expiresAt: Date;
}

export class AccountsError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number, options?: ErrorOptions) {
    super(message, options);
    this.name = "AccountsError";
    this.code = code;
    this.status = status;
  }
}

export interface AccountsServerOptions {
  /** An environment name or the address of the accounts service. */
  accounts: keyof typeof ACCOUNTS_URLS | (string & {});
  /** Your OIDC client id. Needed to check ID tokens and sign-out messages. */
  clientId?: string;
  fetch?: typeof fetch;
}

const can = (account: Pick<Account, "permissions">, permission: string) =>
  account.permissions.includes("*") || account.permissions.includes(permission);
/** LifeSmart's own people can open every tool. Everyone else needs it from their organisation. */
const hasTool = (account: Pick<Account, "principal" | "tools" | "organisation">, tool: string) =>
  account.principal === "employee" && !account.organisation?.support
    ? true
    : account.tools.includes(tool);
export { can, hasTool };

export interface Need {
  permission?: string;
  /** A tool id, like `networth`. */
  tool?: string;
}
/** Null when allowed. Otherwise what to answer. */
export function refusal(account: Account | null, need: Need = {}): AccountsError | null {
  if (!account) return new AccountsError("SIGN_IN", "Sign in to carry on.", 401);
  if (need.permission && !can(account, need.permission)) {
    return new AccountsError("NOT_ALLOWED", "Your account cannot do this.", 403);
  }
  if (need.tool && !hasTool(account, need.tool)) {
    return new AccountsError("NO_TOOL", "Your organisation does not have this tool.", 403);
  }
  return null;
}

type Claims = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

/** Session answers, ID tokens and UserInfo all carry the same organisation claims. */
function readAccount(c: Claims, user: Claims, expiresAt: Date, sessionId: string | null): Account {
  const org = c.org as Organisation | null | undefined;
  return {
    id: text(user.id ?? user.sub),
    email: text(user.email).toLowerCase(),
    emailVerified: (user.emailVerified ?? user.email_verified) === true,
    name: text(user.name),
    image: text(user.image ?? user.picture) || null,
    // Anything unexpected is treated as the one with fewer rights.
    principal: c.principal === "employee" ? "employee" : "external",
    permissions: list(c.permissions),
    organisation: org ?? null,
    tools: list(c.entitlements),
    sessionId,
    expiresAt,
  };
}

export interface LogoutMessage {
  /** The person who signed out, when the message names them. */
  accountId: string | null;
  /** The one session that ended. Null means end them all. */
  sessionId: string | null;
  /** Unique. Remember it for a few minutes to ignore a message sent twice. */
  id: string;
}

export interface WebhookMessage {
  /** Stays the same when a delivery is tried again, so use it to ignore repeats. */
  id: string;
  type: string;
  timestamp: string;
  data: Record<string, string>;
}

export interface KeyCheck {
  active: boolean;
  app?: string;
  label?: string;
  scopes?: string[];
  reason?: "revoked" | "expired" | "wrong_app" | "network" | "rate";
  retry_after?: number;
}

const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";

export type AccountsServer = ReturnType<typeof createAccountsServer>;

export function createAccountsServer(options: AccountsServerOptions) {
  const origin = new URL(
    ACCOUNTS_URLS[options.accounts as keyof typeof ACCOUNTS_URLS] ?? options.accounts,
  ).origin;
  const issuer = `${origin}/api/auth`;
  const doFetch: typeof fetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
  // Cached here and refetched when a token names a key we have not seen. Make one SDK per app,
  // outside the request handler, or the cache is thrown away every time.
  const keys = createRemoteJWKSet(new URL(`${issuer}/jwks`), {
    [customFetch]: (url, init) => doFetch(url, init as RequestInit),
  });

  async function verify(token: string, typ?: string): Promise<JWTPayload> {
    if (!options.clientId) throw new Error("Set clientId to check tokens.");
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: options.clientId,
        clockTolerance: 30,
        ...(typ ? { typ } : {}),
      });
      return payload;
    } catch (cause) {
      throw new AccountsError("BAD_TOKEN", "The token is not valid.", 401, { cause });
    }
  }

  return {
    origin,
    issuer,

    /**
     * For apps on *.lifesmartfinance.com, which share the accounts cookie. Always asks accounts,
     * so a session ended a second ago is already gone. Null when nobody is signed in.
     *
     * Workers on that domain pass the visitor's address on by themselves. From any other server
     * an organisation's network rule would see your server instead and end the session, so use
     * OIDC there.
     */
    async getAccount(from: Request | Headers | string): Promise<Account | null> {
      const header =
        typeof from === "string"
          ? from
          : ((from instanceof Headers ? from : from.headers).get("cookie") ?? "");
      // Only ours. The app's own cookies are none of our business.
      const cookie = header
        .split(/;\s*/)
        .filter((part) => /^(__Secure-|__Host-)?lifesmart/i.test(part))
        .join("; ");
      if (!cookie) return null;
      const res = await doFetch(`${origin}/api/session`, {
        headers: { accept: "application/json", cookie },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401) return null;
      if (!res.ok) {
        throw new AccountsError("UNAVAILABLE", `Accounts answered ${res.status}.`, 503);
      }
      const body = (await res.json()) as Claims & { user?: Claims | null; expiresAt?: string };
      if (!body.user || !body.expiresAt) return null;
      return readAccount(body, body.user, new Date(body.expiresAt), null);
    },

    /** For apps that sign in with OIDC. `nonce` is the one you sent to the sign-in page. */
    async verifyIdToken(token: string, check: { nonce?: string } = {}): Promise<Account> {
      const claims = await verify(token);
      if (check.nonce !== undefined && claims.nonce !== check.nonce) {
        throw new AccountsError("BAD_TOKEN", "The token is for a different sign-in.", 401);
      }
      return readAccount(claims, claims, new Date(claims.exp! * 1000), text(claims.sid) || null);
    },

    /**
     * Checks an OIDC back-channel logout request: a form post with `logout_token`. End your own
     * sessions for what it returns, then answer 200.
     */
    async verifyLogout(from: Request | string): Promise<LogoutMessage> {
      const token =
        typeof from === "string"
          ? from
          : (new URLSearchParams(await from.text()).get("logout_token") ?? "");
      const claims = await verify(token, "logout+jwt");
      const events = claims.events as Claims | undefined;
      // A nonce means someone is passing off an ID token as a sign-out message.
      if (!events?.[LOGOUT_EVENT] || claims.nonce !== undefined || !claims.jti) {
        throw new AccountsError("BAD_TOKEN", "This is not a sign-out message.", 400);
      }
      if (!claims.sub && !claims.sid) {
        throw new AccountsError("BAD_TOKEN", "The message does not say who signed out.", 400);
      }
      return {
        accountId: claims.sub ?? null,
        sessionId: text(claims.sid) || null,
        id: claims.jti,
      };
    },

    signInUrl: (returnTo: string) =>
      `${origin}/sign-in?${new URLSearchParams({ redirect: returnTo })}`,
    signOutUrl: (returnTo: string) =>
      `${origin}/sign-out?${new URLSearchParams({ redirect: returnTo })}`,
    /** Ends the accounts session too, for apps that sign in with OIDC. */
    oidcSignOutUrl(idToken: string, returnTo?: string) {
      const query = new URLSearchParams({ id_token_hint: idToken });
      if (returnTo) query.set("post_logout_redirect_uri", returnTo);
      return `${issuer}/oauth2/end-session?${query}`;
    },

    /**
     * Every endpoint in the API reference, typed:
     * `await accounts.api.GET("/api/me/flags", { headers: { cookie } })`.
     */
    api: createClient<paths>({ baseUrl: origin, fetch: doFetch }),

    /** Checks an API key someone sent to your app, with the limits set for it in admin. */
    async checkApiKey(
      key: string,
      check: { secret: string; app: string; ip?: string | null; endpoint?: string },
    ): Promise<KeyCheck> {
      const { secret, ...rest } = check;
      const res = await doFetch(`${origin}/api/keys/introspect`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
        body: JSON.stringify({ token: key, ...rest }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        throw new AccountsError("UNAVAILABLE", `Accounts answered ${res.status}.`, 503);
      }
      return (await res.json()) as KeyCheck;
    },
  };
}

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/**
 * Checks a webhook from accounts and returns what it says. Throws when the signature is wrong or
 * the message is more than five minutes old. `secret` is the `whsec_` value from admin.
 */
export async function verifyWebhook(
  request: Request,
  secret: string,
  now = Date.now(),
): Promise<WebhookMessage> {
  const bad = (message: string) => new AccountsError("BAD_SIGNATURE", message, 401);
  const id = request.headers.get("webhook-id");
  const timestamp = request.headers.get("webhook-timestamp");
  const signatures = request.headers.get("webhook-signature");
  if (!id || !timestamp || !signatures) throw bad("The signature headers are missing.");
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= 300)) throw bad("The message is too old.");
  const body = await request.text();
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(secret.replace(/^whsec_/, "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  for (const part of signatures.split(" ")) {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) continue;
    let signature: Uint8Array<ArrayBuffer>;
    try {
      signature = bytes(value);
    } catch {
      continue;
    }
    // crypto.subtle.verify compares in constant time.
    if (await crypto.subtle.verify("HMAC", key, signature, signed)) {
      return { id, ...(JSON.parse(body) as Omit<WebhookMessage, "id">) };
    }
  }
  throw bad("The signature does not match.");
}

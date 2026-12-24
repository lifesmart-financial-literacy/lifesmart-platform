/**
 * Browser client for LifeSmart single sign-on.
 *
 * Every LifeSmart app on *.lifesmartfinance.com shares one session cookie set by
 * accounts.lifesmartfinance.com. This client never sees that cookie (it is HttpOnly);
 * it asks the accounts service with `credentials: "include"`. Framework-free: wrap it
 * in a hook or store in your app. Design: docs/adr/0001-single-sign-on.md.
 */

export const ACCOUNTS_URLS = {
  production: "https://accounts.lifesmartfinance.com",
  staging: "https://staging-accounts.lifesmartfinance.com",
} as const;

export type AccountsEnvironment = keyof typeof ACCOUNTS_URLS;

export interface AccountUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  emailVerified: boolean;
}

export interface AccountOrganisation {
  id: string;
  slug: string;
  name: string;
  kind?: string;
  role: string | null;
  support?: boolean;
  entitlements?: string[];
}

export interface AccountSession {
  user: AccountUser;
  /** ISO timestamp. */
  expiresAt: string;
  /** `employee` keeps the staff ladder. `external` is limited to one organisation's tools. */
  principal?: "employee" | "external";
  /** Present for an external membership, or for a staff support session. */
  org?: AccountOrganisation | null;
  /** Tool ids the active organisation (or support session) currently grants. */
  entitlements?: string[];
  /** Set when an external person belongs to more than one organisation. */
  organisations?: { id: string; name: string; slug: string; role: string }[];
}

export interface FirebaseBridgeToken {
  /** Pass to Firebase `signInWithCustomToken`. Valid for one hour. */
  token: string;
  /** Firebase uid the token signs in as (the user's legacy uid when they had one). */
  uid: string;
  expiresIn: number;
}

export interface AccountsClientOptions {
  /** Base URL of the accounts service, or an environment name. Default: production. */
  accountsUrl?: string | AccountsEnvironment;
  /** Injected for tests and non-browser runtimes. Default: global fetch. */
  fetch?: typeof fetch;
}

export class AccountsError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "AccountsError";
    this.status = status;
    this.code = code;
  }
}

export interface AccountsClient {
  readonly accountsUrl: string;
  /** The current session, or null when signed out. Network errors reject. */
  getSession(): Promise<AccountSession | null>;
  signInUrl(returnTo?: string): string;
  signUpUrl(returnTo?: string): string;
  signOutUrl(returnTo?: string): string;
  /** Mints a Firebase custom token for `projectId` (needs a session). */
  getFirebaseToken(projectId: string): Promise<FirebaseBridgeToken>;
  /**
   * Switches to another of the person's organisations. Reload afterwards: what they can open
   * may have changed.
   */
  setOrganisation(organisationId: string): Promise<void>;
  /** Features switched on for the signed-in person. Empty when signed out. A missing flag is off. */
  getFlags(): Promise<Record<string, boolean>>;
}

export function resolveAccountsUrl(value: string | AccountsEnvironment | undefined): string {
  if (!value) return ACCOUNTS_URLS.production;
  if (value === "production" || value === "staging") return ACCOUNTS_URLS[value];
  const url = new URL(value);
  return url.origin;
}

export function createAccountsClient(options: AccountsClientOptions = {}): AccountsClient {
  const accountsUrl = resolveAccountsUrl(options.accountsUrl);
  const doFetch: typeof fetch = options.fetch ?? ((...args) => globalThis.fetch(...args));

  const pageUrl = (path: string, returnTo?: string) => {
    const url = new URL(path, accountsUrl);
    if (returnTo) url.searchParams.set("redirect", returnTo);
    return url.toString();
  };

  return {
    accountsUrl,

    async getSession() {
      const res = await doFetch(`${accountsUrl}/api/session`, {
        method: "GET",
        credentials: "include",
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (res.status === 401) return null;
      if (!res.ok) throw new AccountsError(`Session check failed (${res.status})`, res.status);
      const body = (await res.json()) as {
        authenticated?: boolean;
        user?: AccountUser | null;
        expiresAt?: string | null;
        principal?: "employee" | "external";
        org?: AccountOrganisation | null;
        entitlements?: string[];
        organisations?: AccountSession["organisations"];
      };
      if (!body.authenticated || !body.user || !body.expiresAt) return null;
      return {
        user: body.user,
        expiresAt: body.expiresAt,
        ...(body.principal ? { principal: body.principal } : {}),
        ...(body.org ? { org: body.org } : {}),
        ...(body.entitlements ? { entitlements: body.entitlements } : {}),
        ...(body.organisations ? { organisations: body.organisations } : {}),
      };
    },

    signInUrl: (returnTo) => pageUrl("/sign-in", returnTo),
    signUpUrl: (returnTo) => pageUrl("/sign-up", returnTo),
    signOutUrl: (returnTo) => pageUrl("/sign-out", returnTo),

    async setOrganisation(organisationId) {
      const res = await doFetch(`${accountsUrl}/api/me/active-org`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ organisationId }),
      });
      if (res.ok) return;
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      throw new AccountsError(
        body.message ?? `Switching organisation failed (${res.status})`,
        res.status,
        body.error,
      );
    },

    async getFlags() {
      const res = await doFetch(`${accountsUrl}/api/me/flags`, {
        credentials: "include",
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (res.status === 401) return {};
      if (!res.ok) throw new AccountsError(`Flag check failed (${res.status})`, res.status);
      return ((await res.json()) as { flags?: Record<string, boolean> }).flags ?? {};
    },

    async getFirebaseToken(projectId) {
      const res = await doFetch(`${accountsUrl}/api/firebase-token`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ projectId }),
        cache: "no-store",
      });
      const body = (await res.json().catch(() => ({}))) as Partial<FirebaseBridgeToken> & {
        error?: string;
      };
      if (!res.ok || !body.token || !body.uid) {
        throw new AccountsError(
          `Firebase token request failed (${res.status})`,
          res.status,
          body.error,
        );
      }
      return { token: body.token, uid: body.uid, expiresIn: body.expiresIn ?? 3600 };
    },
  };
}

/** Worker bindings. Vars are in wrangler.toml; secrets via `wrangler secret put [--env staging]`. */
export interface Env {
  ASSETS: Fetcher;
  /** Marketing site D1 (`enquiries` table). Read with aggregate queries only. */
  ENQUIRIES_DB?: D1Database;

  /** Public origin, e.g. https://analytics.lifesmartfinance.com. */
  APP_URL: string;
  /** "production" | "staging" | "development". Shown in the header. */
  APP_ENV: string;

  /** OIDC issuer, e.g. https://accounts.lifesmartfinance.com/api/auth. */
  LIFESMART_SSO_ISSUER: string;
  /** Secret. Client id from `npm run sso:add-client` in apps/accounts. */
  LIFESMART_SSO_CLIENT_ID?: string;
  /** Secret. */
  LIFESMART_SSO_CLIENT_SECRET?: string;
  /** Secret. 32+ random bytes; signs the session cookie. */
  SESSION_SECRET?: string;
  /** Permission required to open the dashboard. Defaults to analytics.view. */
  REQUIRED_PERMISSION?: string;

  /** Secret. The Google service account JSON key (Viewer on every GA4 property in config.ts). */
  GA_SERVICE_ACCOUNT_JSON?: string;
  /** Optional JSON overriding config.ts GA4 sources per app. */
  GA4_PROPERTY_OVERRIDES?: string;

  /** Cloudflare account that owns the Web Analytics sites. */
  CF_ACCOUNT_ID?: string;
  /** Secret. API token with Account > Account Analytics > Read. */
  CF_API_TOKEN?: string;

  /**
   * "auto" (default): demo numbers for any source whose credentials are missing.
   * "on": demo numbers everywhere. "off": never; a missing source shows as not connected.
   */
  DEMO_MODE?: string;
  /**
   * "dev" skips SSO, but only when the request is to localhost. Ignored everywhere else.
   */
  AUTH_MODE?: string;
}

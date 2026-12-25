/** Worker bindings. Secrets are set with `wrangler secret put`; vars live in wrangler.toml. */
export interface Env {
  /** Neon connection string for the accounts database (secret). */
  DATABASE_URL: string;
  /** Better Auth signing secret, 32+ random bytes (secret). */
  BETTER_AUTH_SECRET: string;
  /** Newer secrets while one is being replaced, newest first: "2:new,1:old" (secret). secrets.ts. */
  BETTER_AUTH_SECRETS?: string;
  /** The same, one version in each: BETTER_AUTH_SECRET_V2 is newer than _V1 (secrets). */
  [version: `BETTER_AUTH_SECRET_V${number}`]: string | undefined;
  /** "refuse" after a leak: older secrets only decrypt, so everyone signs in again (var). */
  BETTER_AUTH_OLD_SIGNATURES?: string;
  /** Public origin of this Worker, e.g. https://accounts.lifesmartfinance.com (var). */
  ACCOUNTS_URL: string;
  /** Cookie domain shared by every app, e.g. lifesmartfinance.com (var). Empty = host-only cookie. */
  COOKIE_DOMAIN?: string;
  /**
   * Cookie name prefix (var). Staging and production share the parent domain, so they
   * must use different prefixes or a staging sign-in would overwrite the production cookie.
   */
  COOKIE_PREFIX?: string;
  /**
   * Comma-separated extra origins allowed to read /api/session and to be redirect targets,
   * on top of https://*.<COOKIE_DOMAIN>. Use for localhost dev and *.pages.dev previews (var).
   */
  EXTRA_TRUSTED_ORIGINS?: string;
  /** Google OAuth client (secrets). Google sign-in is only offered when both are set. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Microsoft Entra ID app (secrets). Microsoft sign-in is only offered when both are set. */
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  /**
   * Legacy Firebase project whose email/password users are migrated on first sign-in
   * (Home: lifesmart-home). Web API key is public (it ships in Home's bundle), so it is a var.
   */
  LEGACY_FIREBASE_PROJECT_ID?: string;
  LEGACY_FIREBASE_WEB_API_KEY?: string;
  /**
   * JSON object mapping Firebase project id -> service-account JSON (secret). Enables
   * POST /api/firebase-token for those projects, so Firebase apps (Home, Financial Quiz)
   * can keep using Firestore rules keyed on request.auth.uid.
   */
  FIREBASE_SERVICE_ACCOUNTS?: string;
  /**
   * "true" turns on the OIDC provider at /api/auth/oauth2/* (issuer `${ACCOUNTS_URL}/api/auth`)
   * for apps outside lifesmartfinance.com. Needs migrations/0002_oidc.sql (var).
   */
  OIDC_PROVIDER_ENABLED?: string;
  /** Resend API key (secret). Turns on email verification and password reset. */
  RESEND_API_KEY?: string;
  /** Resend webhook signing secret (secret, whsec_…). Updates email_log delivery status. */
  RESEND_WEBHOOK_SECRET?: string;
  /** From address for those emails, on a Resend-verified domain (var). */
  EMAIL_FROM?: string;
  /** Emails a day the Resend plan allows. Only used to warn. 100, the free plan's, when unset. */
  EMAIL_DAILY_LIMIT?: string;
  /**
   * Who may create an account (var): "invite" (default, also when unset) = only people with
   * an invite or an allow-listed email domain; "open" = anyone. Existing users always sign in.
   */
  SIGNUP_MODE?: string;
  /** Privacy policy and (optional) terms pages linked from sign-up (vars). */
  PRIVACY_URL?: string;
  /** Linked from the footer. Not linked when it is not set. */
  STATUS_URL?: string;
  TERMS_URL?: string;
  /**
   * GA4 measurement ID for consent-gated suite analytics (var, public). Blank by default:
   * accounts has no dedicated stream yet. TODO: create a LifeSmart GA4 web stream for
   * accounts.lifesmartfinance.com and set GA_MEASUREMENT_ID in wrangler.toml [vars].
   */
  GA_MEASUREMENT_ID?: string;
  /**
   * Optional Cloudflare Web Analytics site token (32 hex). Zone-level CWA already covers
   * *.lifesmartfinance.com; leave blank unless a per-site beacon is required.
   */
  CF_BEACON_TOKEN?: string;
  /**
   * Analytics API v1 secret (secret). Comma-separated values allowed for rotation overlap.
   * Missing → `/api/analytics/v1/*` (except /health) returns 503 analytics_api_disabled.
   */
  ANALYTICS_API_KEY?: string;
  /**
   * Shared server-to-server secret for POST /api/keys/introspect (secret).
   * Apps may set the same value as LIFESMART_KEYS_APP_TOKEN when calling introspection.
   */
  KEYS_INTROSPECT_SECRET?: string;
  /**
   * Optional Cloudflare Access sync when disabling/enabling accounts (staging Zero Trust).
   * Both CF_ACCOUNT_ID (var) and CF_API_TOKEN (secret) must be set; otherwise Access cuts
   * are skipped cleanly. See docs/zero-trust-access.md.
   */
  CF_ACCOUNT_ID?: string;
  /** Token with Access Groups Edit + Organizations Revoke (secret). */
  CF_API_TOKEN?: string;
  /** Access group for non-@lifesmartfinance.com staff (var). Default lifesmart-registered-staff. */
  CF_ACCESS_STAFF_GROUP?: string;
  /** Deny/block group for disabled @lifesmartfinance.com users (var). Default lifesmart-disabled-accounts. */
  CF_ACCESS_DENY_GROUP?: string;
  /**
   * Optional R2 bucket for staff avatar uploads (binding). When unset, avatars are a
   * URL on user.image or a generated initials SVG data-URL.
   */
  PROFILE_AVATARS?: R2Bucket;
  /** Where to send a copy of the audit log, such as a SIEM's HTTP collector (var). */
  AUDIT_STREAM_URL?: string;
  /** Signs those requests: x-lifesmart-signature is t=<seconds>,v1=<HMAC-SHA256 of "t.body"> (secret). */
  AUDIT_STREAM_SECRET?: string;
  /** Proves our SAML requests, for providers that insist. PEM, made with openssl. */
  SAML_PRIVATE_KEY?: string;
  SAML_CERTIFICATE?: string;
  /** Optional R2 bucket for a write-once copy of the audit log (binding). Give it a bucket lock. */
  AUDIT_ARCHIVE?: R2Bucket;
  /** Public base URL for objects in PROFILE_AVATARS (var), e.g. https://avatars.example.com */
  PROFILE_AVATARS_PUBLIC_BASE?: string;
  /**
   * Optional alert sink (secret). Unexpected errors and failed jobs are posted here as JSON with
   * a `text` field, which Slack incoming webhooks and most relays accept as they are.
   */
  ERROR_WEBHOOK_URL?: string;
  /** Languages besides English people may choose, such as "cy" (var). See docs/i18n.md. */
  LANGUAGES?: string;
  /** Must be "true" for organisations to pay here (var). See docs/infrastructure/stripe.md. */
  STRIPE_BILLING_ENABLED?: string;
  /** A restricted key, not the full one (secret). */
  STRIPE_SECRET_KEY?: string;
  /** Checks that a webhook really came from Stripe. Comma-separated while it is changed (secret). */
  STRIPE_WEBHOOK_SECRET?: string;
  /** Workers rate limiting binding for public endpoints. Absent locally, where it allows. */
  EDGE_LIMITER?: RateLimit;
}

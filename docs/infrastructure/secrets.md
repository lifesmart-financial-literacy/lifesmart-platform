# Secrets

This page lists **names and locations only**. Never commit values, never
paste them into tickets or docs, and never print them in logs.

## Accounts Worker

Cloudflare secrets (`wrangler secret put [--env staging] NAME`):

- `DATABASE_URL`
- `BETTER_AUTH_SECRET`, and `BETTER_AUTH_SECRETS` once it has been replaced
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (set on production and staging; the OAuth client is in GCP project `lifesmart-accounts` on `humzabutt1711@gmail.com`)
- `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` (optional, not set yet; see [auth-and-sso.md](auth-and-sso.md))
- `RESEND_API_KEY`
- `FIREBASE_SERVICE_ACCOUNTS` (JSON for the Firebase projects the bridge signs tokens for: staging `{home, investing-staging}`, production `{home, investing-tool}`)
- `ANALYTICS_API_KEY` (comma-separated OK) - Analytics API v1; see [API-KEYS.md](../API-KEYS.md)
- `KEYS_INTROSPECT_SECRET` - `POST /api/keys/introspect`
- `AUDIT_STREAM_SECRET` (optional) - signs the copy of the audit log sent to `AUDIT_STREAM_URL`
- `ERROR_WEBHOOK_URL` (optional) - where unexpected errors are posted

GitHub (lifesmart-platform `staging` environment, for the accounts staging
workflow when Actions is working): `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, `ACCOUNTS_DATABASE_URL`,
`ACCOUNTS_BETTER_AUTH_SECRET`, `ACCOUNTS_BETTER_AUTH_SECRETS`, `ACCOUNTS_GOOGLE_CLIENT_ID`,
`ACCOUNTS_GOOGLE_CLIENT_SECRET`, `ACCOUNTS_MICROSOFT_CLIENT_ID`,
`ACCOUNTS_MICROSOFT_CLIENT_SECRET`, `ACCOUNTS_FIREBASE_SERVICE_ACCOUNTS`.

Optional: `SAML_PRIVATE_KEY` and `SAML_CERTIFICATE` (PEM), only for an organisation whose provider
insists on signed SAML requests. See [ORGANISATION-SIGN-IN.md](../ORGANISATION-SIGN-IN.md).

**Never just change `BETTER_AUTH_SECRET`.** It also encrypts two-step codes, webhook secrets and
organisations' sign-in secrets, and those could no longer be read. Add the new one to
`BETTER_AUTH_SECRETS` instead: [replacing secrets](./secret-rotation.md) has the steps for this and
every other secret.

Local: `apps/accounts/.dev.vars` (from `.dev.vars.example`).

`LEGACY_FIREBASE_WEB_API_KEY` is a **public** Firebase web API key stored as
a wrangler _var_ (the same class of value Home ships in its client bundle).
It is not a service-account key.

## LifeSmart.live (Buzzer)

Cloudflare secrets per `staging` / `production` env, names from
`apps/api/.dev.vars.example`:

- `DATABASE_URL`, `STAFF_DATABASE_URL`
- `BETTER_AUTH_SECRET`, optional `BETTER_AUTH_API_KEY`
- `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`
- `STRIPE_SECRET_KEY` (a restricted key), `STRIPE_WEBHOOK_SECRET`: only once payments are switched
  on, see [stripe.md](stripe.md)
- `STAFF_REVIEW_TOKEN`
- `ANALYTICS_CONTINUITY_HMAC_SECRET`
- `TEACHER_SOCKET_PRIVATE_KEY` (public half may also be set)
- `LIFESMART_SSO_CLIENT_ID`, `LIFESMART_SSO_CLIENT_SECRET`

Local: `apps/api/.dev.vars`. `npm run keys:generate` fills empty key fields.
`BETTER_AUTH_URL` is not a secret (site URL).

GitHub secrets include `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`DATABASE_URL`, `PRODUCTION_DATABASE_URL`, `PRODUCTION_MIGRATE_DATABASE_URL`,
`RESEND_API_KEY`, and `CI_DATABASE_URL`. The leftover `SENTRY_DSN` GitHub
Actions secret was deleted on 29 November 2026 (Sentry was removed - see
Buzzer ADR 0016). Variable: `GA_MEASUREMENT_ID`.

## Financial Quiz

- Cloudflare secret: `FIREBASE_SERVICE_ACCOUNT` (per Worker env).
- Build-time web config: GitHub **variables** named
  `VUE_APP_FIREBASE_*` (production) and `STAGING_VUE_APP_FIREBASE_*`
  (staging), plus `GA_MEASUREMENT_ID`. These are client values; still do
  not copy them into docs casually.
- GitHub secret: `CLOUDFLARE_API_TOKEN`.
- Local: `.env` / `.env.staging` from `.env.example`.
  `FIREBASE_ADMIN_SDK_PATH` points at a git-ignored service-account file
  (`*-service-account*.json`).
- No extra LifeSmart SSO secrets (the bridge uses the accounts cookie plus
  `FIREBASE_SERVICE_ACCOUNTS` on the accounts Worker).

## Net Worth Tool

API Cloudflare secrets / `apps/api/.dev.vars`, names include:

- `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `DATABASE_URL_READONLY`
- `ENCRYPTION_SECRET`, `BETTER_AUTH_SECRET`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_FROM_ADDRESS`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`,
  `CLOUDFLARE_R2_SECRET_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_HOSTNAME`
- Bunny keys (`BUNNY_*`) when that storage path is used
- `LIFESMART_SSO_CLIENT_ID`, `LIFESMART_SSO_CLIENT_SECRET`

GitHub: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; variable
`GA_MEASUREMENT_ID`. Local root `.env.example` and `apps/web/.env.example`
(`VITE_API_URL`).

## SPZero

- Cloudflare secrets / `website/.dev.vars`: `POSTGRES_URL`,
  `JWT_SECRET_KEY`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`,
  `LIFESMART_SSO_CLIENT_ID`, `LIFESMART_SSO_CLIENT_SECRET`,
  plus `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` for some scripts.
- `VITE_CLOUDFLARE_R2_BUCKET_URL` is a public asset base URL.
- GitHub: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; variables
  `GA_MEASUREMENT_ID`, `ANALYTICS_AUDIENCE`.

## Home

- GitHub secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the
  Firebase web config still named `REACT_APP_FIREBASE_*` (the CI workflow
  maps them to `VITE_FIREBASE_*`).
- GitHub variables: `GA_MEASUREMENT_ID`, `SSO_ENABLED`, `ACCOUNTS_URL`,
  `SSO_FIREBASE_PROJECT`.
- Local: `.env` from `.env.example`. Optional `VITE_CF_BEACON_TOKEN`.

## Marketing site

- Cloudflare secrets per env: `RESEND_API_KEY`, `CONTACT_TO_EMAIL`,
  `RESEND_FROM_EMAIL`, and Turnstile names (`TURNSTILE_SECRET_KEY`,
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_HOSTNAMES`) even though
  `TURNSTILE_ENABLED` is currently `"false"`.
- GitHub: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; variable
  `GA_MEASUREMENT_ID`.
- Local: `.dev.vars` from `.dev.vars.example`.

## Budget Tool

- No Cloudflare secrets. Public GitHub variable `GA_MEASUREMENT_ID`
  (`G-4PWJM2848E`), baked in at build time as `VITE_GA_MEASUREMENT_ID`.
- Desktop Wrangler Pages deploys (Actions is billing-blocked): project
  `lifesmart-budget` for production (`budget.lifesmartfinance.com`), project
  `lifesmart-budget-staging` for staging (`staging-budget.lifesmartfinance.com`).

## Life Balance and calculator

- No Cloudflare secrets in GitHub for Life Balance. Deploys use the
  Cloudflare Pages dashboard Git integration on project `lifebalance`;
  credentials live in the Cloudflare dashboard, not in the repo.
- Calculator GitHub: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`;
  variable `GA_MEASUREMENT_ID`. Optional local `VITE_CF_BEACON_TOKEN`.

## Shared rules

- Use `wrangler secret put NAME [--env ENV]` for Worker secrets. Some apps
  have a helper (Net Worth: `npm run cf:secrets`).
- Put the accounts or Neon URL in a file **outside** the repo when running
  `sso:add-client --database-url-file`, then delete any `--out` client
  file after putting the secret.
- The GitHub token used by Actions historically could not manage the
  `lifesmart.live` zone; prefer a desktop login for Buzzer deploys until
  that is fixed.

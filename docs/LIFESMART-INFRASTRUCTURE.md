# LifeSmart infrastructure - this repo

This repository is the shared platform for the LifeSmart suite: published
packages, reusable GitHub Actions, and the **accounts** service
(`apps/accounts`), which is the single sign-on Worker at
[accounts.lifesmartfinance.com](https://accounts.lifesmartfinance.com).

The canonical suite guide (every app, hosting, Neon, Firebase, SSO,
analytics, secrets, deploys and runbooks) is:

**[docs/infrastructure/](./infrastructure/README.md)**

Read that first. This page only covers what lives _in this repo_.

## Accounts service

|            |                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| Production | https://accounts.lifesmartfinance.com (`GET /api/health`)                                                  |
| Staging    | https://staging-accounts.lifesmartfinance.com                                                              |
| Workers    | `lifesmart-accounts` (default wrangler env) and `lifesmart-accounts-staging`                               |
| Stack      | Cloudflare Worker, Hono, Better Auth, Drizzle, Neon HTTP driver                                            |
| Data       | Neon `lifesmart-accounts` (`morning-grass-67384062`) / `lifesmart-accounts-staging` (`red-water-03348136`) |
| Email      | Resend, from `accounts@lifesmartfinance.com`                                                               |

Existing “login” _is_ the accounts site (email/password, Google when the
OAuth redirect URIs are configured). It issues the shared cookie and, for
OIDC apps, authorisation codes. Flag: `OIDC_PROVIDER_ENABLED` (on in
staging and production).

### Deploy

```sh
cd apps/accounts
npm ci
# staging
npm run deploy:staging
# production (desktop wrangler login; no release tag)
npx wrangler deploy
npx wrangler secret put DATABASE_URL            # and --env staging when needed
npx wrangler rollback <VERSION>                 # or --env staging
```

### Local

```sh
cd apps/accounts
cp .dev.vars.example .dev.vars   # fill a *dev* Neon branch URL
npm run db:migrate
npm run dev                      # http://localhost:8787
npm test && npm run typecheck
```

Use an empty `COOKIE_DOMAIN` locally. Commands to register apps:
`npm run sso:add-client` (see [add-sso-to-an-app.md](./add-sso-to-an-app.md)).

### Env and secrets (names only)

Wrangler vars: `ACCOUNTS_URL`, `COOKIE_DOMAIN`, `COOKIE_PREFIX`,
`EXTRA_TRUSTED_ORIGINS`, `LEGACY_FIREBASE_PROJECT_ID`,
`LEGACY_FIREBASE_WEB_API_KEY` (public web key), `OIDC_PROVIDER_ENABLED`,
`EMAIL_FROM`.

Secrets: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `FIREBASE_SERVICE_ACCOUNTS`.
Details: [infrastructure/secrets.md](./infrastructure/secrets.md).

## Packages

`packages/analytics`, `auth-client`, `money-core`, `tokens` publish to
GitHub Packages. See [publishing.md](./publishing.md) and
[infrastructure/shared-packages.md](./infrastructure/shared-packages.md).

## Analytics, Stripe, CI

Accounts has no product GA4 banner of its own. Stripe is not used here.
GitHub Actions is currently billing-blocked, so Worker deploys run from the
desktop; see [infrastructure/ci-cd.md](./infrastructure/ci-cd.md).

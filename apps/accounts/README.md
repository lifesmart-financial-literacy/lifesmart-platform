# accounts app (accounts.lifesmartfinance.com)

The LifeSmart single sign-on service: one LifeSmart account for every tool on
`*.lifesmartfinance.com`. Design and rollout: [`docs/adr/0001-single-sign-on.md`](../../docs/adr/0001-single-sign-on.md). Suite infrastructure: [`docs/infrastructure/`](../../docs/infrastructure/README.md) and [`docs/LIFESMART-INFRASTRUCTURE.md`](../../docs/LIFESMART-INFRASTRUCTURE.md).

Cloudflare Worker, [Hono](https://hono.dev), [Better Auth](https://better-auth.com) 1.7 on Neon
(Drizzle adapter over the Neon HTTP driver). It is a standalone npm project, not part of the
root workspaces, so its Worker dependencies never touch the published packages' lockfile.

## Endpoints

| Route                                   | What it does                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /sign-in`, `/sign-up`, `/sign-out` | Pages. `?redirect=` must be on a trusted origin (`*.lifesmartfinance.com`), otherwise ignored.             |
| `GET /`, `/invite`, `/check-email`      | Account page; invite acceptance (`?token=`); "check your email" with resend.                               |
| `GET /forgot-password`, `/error`        | Password reset request; friendly errors (`?error=invite_required`, expired links, …).                      |
| `GET /admin`, `/api/admin/*`            | Staff-only admin area (role `admin`): invites, users, allowed domains, audit log.                          |
| `GET /api/me/apps`                      | Launcher tiles (registry + organisation entitlements) and previously linked apps.                          |
| `POST /api/me/apps/:id/request-access`  | Ask the organisation admin to turn on a locked app (queued, not emailed, when mail is off).                |
| `GET /go/:id`                           | One-tap redirect to an available app (PWA shortcuts).                                                      |
| `/api/auth/*`                           | Better Auth (email + password, Google when configured, sign-out). Rate limited, origin checked.            |
| `GET /api/session`                      | `{ authenticated, user, expiresAt }` for the shared cookie; credentialed CORS for trusted apps.            |
| `POST /api/firebase-token`              | `{ projectId }` → Firebase custom token, so Firestore apps (Home, Financial Quiz) keep working.            |
| `GET /api/health/ready`                 | Readiness: database reachable and migrations match this build. 503 otherwise.                              |
| `GET /api/health`                       | Liveness.                                                                                                  |
| `POST /api/analytics`                   | First-party product events (closed catalogue, same-origin). No personal data.                              |
| `/api/analytics/v1/*`                   | Key-protected Analytics API (aggregates only). See [`docs/ANALYTICS-API.md`](../../docs/ANALYTICS-API.md). |
| `POST /api/keys/introspect`             | Server-to-server API key introspection. See [`docs/API-KEYS.md`](../../docs/API-KEYS.md).                  |
| `/api/auth/oauth2/*`, `GET /consent`    | OIDC provider (when `OIDC_PROVIDER_ENABLED=true`), for apps outside `lifesmartfinance.com`.                |

### Analytics

Consent-gated GA4 via `@lifesmart-financial-literacy/analytics` (vendored). Set
`GA_MEASUREMENT_ID` in `wrangler.toml` `[vars]` for production once a LifeSmart GA4 stream
exists for this host (TODO: property ID TBD). Blank by default - the helper is a no-op.
Optional `CF_BEACON_TOKEN` for a per-site Cloudflare Web Analytics beacon (zone-level CWA
already covers `*.lifesmartfinance.com`).

First-party events (`login`, `sign_up`, `sso_authorize`, `permission_denied`) are written to
Neon `analytics_event` (migration `0006_analytics_events.sql`). The browser gets one small
script, `client/analytics.ts`. Run `npm run embed-analytics` after changing `packages/analytics`.

The session cookie (`<COOKIE_PREFIX>.session_token`) is `HttpOnly; Secure; SameSite=Lax;
Domain=lifesmartfinance.com`. Staging uses the `lifesmart-staging` prefix so it never clobbers
the production cookie on the shared parent domain.

**Legacy Home users** are migrated lazily: on their first sign-in, if no LifeSmart account
exists for the email and Firebase (`LEGACY_FIREBASE_PROJECT_ID`) accepts the password, the
account is created with that password and linked to their Firebase uid (`firebase_link`).
`/api/firebase-token` then signs them into Home's Firestore as the same uid, so their data and
the existing Firestore rules are untouched. Firebase users with a verified email (e.g. Google)
are matched by email only when the LifeSmart account's email is verified too.

## Who can sign up

Invite only (`SIGNUP_MODE = "invite"`): new accounts need an invite link or an allowlisted email
domain; existing users and legacy Home users are unaffected. Staff manage invites, users and
domains at `/admin` or with `npm run sso:invite` and friends. See
[`docs/accounts-access.md`](../../docs/accounts-access.md).

## Email (verification and password reset)

With the `RESEND_API_KEY` secret set, sign-up sends a confirmation email, the account page can
resend it, and `/forgot-password` → `/reset-password` resets a password (link valid one hour,
other sessions revoked). Sign-in never requires a confirmed email, so existing users are not
locked out; apps that need a proven email (Buzzer, Firebase email matching) check
`emailVerified` / the `email_verified` claim. Sender: `EMAIL_FROM` (Resend-verified domain).
`EMAIL_DAILY_LIMIT` is how many emails a day the Resend plan allows (100 when unset). Admin warns
before a list of invitations would go over it.

## OIDC provider (apps on other domains)

Apps that cannot read the shared cookie (Buzzer on `lifesmart.live`) sign in with standard
OpenID Connect (authorization code + PKCE). Issuer: `https://accounts.lifesmartfinance.com/api/auth`
(staging: `https://staging-accounts.lifesmartfinance.com/api/auth`); discovery at
`<issuer>/.well-known/openid-configuration`. Scopes: `openid profile email offline_access`.

Turn it on per environment with `OIDC_PROVIDER_ENABLED = "true"` after applying
`migrations/0002_oidc.sql`. Clients are first-party and skip consent; register one with:

```sh
DATABASE_URL=... node scripts/oidc-client.mjs --id buzzer --name Buzzer \
  --redirect https://lifesmart.live/api/auth/oauth2/callback/lifesmart --out ./buzzer-client.json
```

The secret is written only to `--out` (hand it to the app's secret store, then delete the file).

**Adding a new app?** Use `npm run sso:add-client` (also `sso:list-clients`, `sso:remove-client`,
`sso:firebase-projects`) and follow [`docs/add-sso-to-an-app.md`](../../docs/add-sso-to-an-app.md).

## Operations

- **Logs.** One JSON line per request (`event: "request"`, route pattern, status, duration, request id)
  and one per problem. The `x-request-id` header, the reference on error pages and
  `audit_log.request_id` are the same id, so a screenshot from a user is enough to find the request.
  Set the `ERROR_WEBHOOK_URL` secret to be told about unhandled errors.
- **Scheduled jobs** (`src/jobs.ts`). The cron fires hourly, each job runs when it is due, and every
  run is kept in `job_run`. `GET /api/admin/system` shows the last result of each.
- **Retention** (`src/retention.ts`). Expired sessions go after 30 days, expired tokens and codes after
  7, audit logs after 30 days unless changed in Admin, and email logs after the admin setting. A
  monthly GitHub Actions workflow (`.github/workflows/accounts-audit-cleanup.yml`) also deletes
  audit rows past that limit in one database call (`npm run db:purge-audit`). Analytics events are
  kept until an admin sets a limit.
- **Rate limits** (`src/rate-limit.ts`). A Cloudflare binding per address first, then exact counts in
  Postgres, with addresses hashed.
- **Migrations** run once each, in a transaction, and are recorded in `schema_migrations`. Never edit
  one that has shipped: add a new file and update `src/migration-version.ts`.
  `npm run db:migrate -- --status` shows what is pending; `--check` fails when anything is.

## Develop

```sh
cd apps/accounts
npm ci
npm run local                    # the whole app with sample data, http://localhost:8799
npm test                         # Vitest: memory stores, and Postgres in process for SQL
npm run test:e2e                 # Playwright on desktop and phone sizes, starts its own server
npm run test:visual              # every page beside its picture in e2e/screens (add `-- --update-snapshots`
                                 # after an intended change, then look at the pictures that changed)
npm run lighthouse               # speed on a cheap phone on slow 4G, with limits
npm run typecheck
```

`npm run local` needs no accounts, keys or database. It applies the real migrations to an
in-process Postgres and fills it with one person at each access level, three organisations and
invitations in every state (`local/seed.ts`). Sign in as `owner@staff.example` with the password
in `local/password.ts`. Emails are never sent: read them at `/local/mail`. Data resets on restart.

Use `npm run dev` for the real Worker runtime against a dev Neon branch. It needs `.dev.vars`
(copy `.dev.vars.example`) and `npm run db:migrate`.

## Deploy

Run the **Accounts staging deploy** workflow (Actions → workflow_dispatch). It needs, in the
repo's `staging` environment: secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`ACCOUNTS_DATABASE_URL`, `ACCOUNTS_BETTER_AUTH_SECRET`; optional `ACCOUNTS_GOOGLE_CLIENT_ID`,
`ACCOUNTS_GOOGLE_CLIENT_SECRET`, `ACCOUNTS_MICROSOFT_CLIENT_ID`,
`ACCOUNTS_MICROSOFT_CLIENT_SECRET`, `ACCOUNTS_FIREBASE_SERVICE_ACCOUNTS`.

Production (`accounts.lifesmartfinance.com`, the default env) is deployed by a maintainer with
`npx wrangler deploy` and the same secrets set via `wrangler secret put`.

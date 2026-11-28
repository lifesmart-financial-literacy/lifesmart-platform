# accounts app (accounts.lifesmartfinance.com)

The LifeSmart single sign-on service: one LifeSmart account for every tool on
`*.lifesmartfinance.com`. Design and rollout: [`docs/adr/0001-single-sign-on.md`](../../docs/adr/0001-single-sign-on.md).

Cloudflare Worker, [Hono](https://hono.dev), [Better Auth](https://better-auth.com) 1.7 on Neon
(Drizzle adapter over the Neon HTTP driver). It is a standalone npm project, not part of the
root workspaces, so its Worker dependencies never touch the published packages' lockfile.

## Endpoints

| Route                                   | What it does                                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /sign-in`, `/sign-up`, `/sign-out` | Pages. `?redirect=` must be on a trusted origin (`*.lifesmartfinance.com`), otherwise ignored.  |
| `/api/auth/*`                           | Better Auth (email + password, Google when configured, sign-out). Rate limited, origin checked. |
| `GET /api/session`                      | `{ authenticated, user, expiresAt }` for the shared cookie; credentialed CORS for trusted apps. |
| `POST /api/firebase-token`              | `{ projectId }` → Firebase custom token, so Firestore apps (Home, Financial Quiz) keep working. |
| `GET /api/health`                       | Liveness.                                                                                       |

The session cookie (`<COOKIE_PREFIX>.session_token`) is `HttpOnly; Secure; SameSite=Lax;
Domain=lifesmartfinance.com`. Staging uses the `lifesmart-staging` prefix so it never clobbers
the production cookie on the shared parent domain.

**Legacy Home users** are migrated lazily: on their first sign-in, if no LifeSmart account
exists for the email and Firebase (`LEGACY_FIREBASE_PROJECT_ID`) accepts the password, the
account is created with that password and linked to their Firebase uid (`firebase_link`).
`/api/firebase-token` then signs them into Home's Firestore as the same uid, so their data and
the existing Firestore rules are untouched. Firebase users with a verified email (e.g. Google)
are matched by email only when the LifeSmart account's email is verified too.

## Develop

```sh
cd apps/accounts
npm ci
cp .dev.vars.example .dev.vars   # fill in a dev Neon branch
npm run db:migrate               # DATABASE_URL=... npm run db:migrate
npm run dev                      # http://localhost:8787
npm test                         # Vitest, Better Auth on the memory adapter
npm run typecheck
```

## Deploy (staging only)

Run the **Accounts staging deploy** workflow (Actions → workflow_dispatch). It needs, in the
repo's `staging` environment: secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`ACCOUNTS_DATABASE_URL`, `ACCOUNTS_BETTER_AUTH_SECRET`; optional `ACCOUNTS_GOOGLE_CLIENT_ID`,
`ACCOUNTS_GOOGLE_CLIENT_SECRET`, `ACCOUNTS_FIREBASE_SERVICE_ACCOUNTS`. Production is
deliberately not wired up yet.

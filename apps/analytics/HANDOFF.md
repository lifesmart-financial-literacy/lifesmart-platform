# Analytics dashboard: work in progress (handoff, 1 Dec 2026)

Branch `feat/analytics-dashboard`. Nothing is deployed, no PR exists, no migration has run.

## Done

- `packages/permissions`: new key `analytics.view` (group "Analytics"). Admin (implicit all) and
  Leadership (all except `accounts.roles.manage`) get it; Staff/Intern do not. Test added.
- `apps/accounts/migrations/0007_analytics_view.sql`: grants it to existing `admin`/`leadership`
  role rows, removes it from `staff`/`intern`. Idempotent. NOT applied anywhere yet.
- Root `package-lock.json` resynced (`npm ci` failed on main: permissions package missing from lock).
- `apps/analytics` Worker (Hono) in `worker/`:
  - `config.ts` app → GA4 property/stream/hosts map (below), conversions per app.
  - `auth.ts` OIDC code+PKCE against accounts, ID token verified via JWKS, userinfo for
    `permissions`, HS256 session cookie (8h). `AUTH_MODE=dev` bypass only on localhost.
  - `ga4.ts` service-account JWT → token, `batchRunReports`, streamId+hostName filter.
  - `cloudflare.ts` RUM GraphQL (`rumPageloadEventsAdaptiveGroups`, tested via the connector).
  - `enquiries.ts` aggregate-only D1 queries on the marketing `enquiries` table.
  - `demo.ts` deterministic demo data; `data.ts` overview + per-app assembly with per-source
    state (`live|demo|off|error`); `cache.ts` Cache API + memory cache (GA 15m, CF 10m, D1 5m).
  - `index.ts` routes: `/api/health`, `/api/me`, `/api/auth/login`,
    `/api/auth/callback/lifesmart`, `POST /api/auth/logout`, `/api/data/overview?range=7|28|90`,
    `/api/data/apps/:id?range=`, `/api/data/apps`. Static UI via ASSETS (SPA fallback).
- `wrangler.toml` (prod + `env.staging`, custom domains, D1 bindings, DEMO_MODE off in prod),
  `.dev.vars.example`, `vite.config.ts`, `index.html` (OG/Twitter tags, favicons, manifest),
  `public/` (brand icons copied from accounts, fonts, `_headers` CSP, robots), `components.json`,
  `scripts/release.mjs` (tags `analytics-v*`), `scripts/write-app-version.mjs`.
- UI started: `src/index.css` (LifeSmart tokens, Tailwind v4), `src/lib/{utils,api,router}.ts`.

## Left (staging / production only — UI and local checks are done on this branch)

1. Staging: register OIDC client (`npm run sso:add-client -- --env staging --app analytics
--origin https://analytics-staging.lifesmartfinance.com`), apply 0006 to accounts staging
   (red-water-03348136), redeploy accounts staging so the catalogue knows the key, deploy
   `lifesmart-analytics-staging` with demo data, set secrets, add the custom domain.
2. Production only after the GA service account exists: Neon backup branch on
   `lifesmart-accounts` (morning-grass-67384062, LifeSmart org), apply 0006, deploy accounts, then analytics.

## Also done (this continuation)

- React UI: sign-in, no-access, overview, per-app detail; shadcn + Magic UI + Motion + spotlight cards.
- Tests, typecheck, build, ESLint, Prettier; root `dev:analytics` / `release:analytics` / setup.mjs.
- README; GA ID docs (Budget `G-4PWJM2848E`, marketing `G-GTM1TM0984`).
- Local auth: `AUTH_MODE=dev` + `APP_ENV=development` (wrangler remaps custom domains).

## GA4 map (verified with the GA connector)

| App                                                                                         | Property  | Stream      | Measurement ID                                                       |
| ------------------------------------------------------------------------------------------- | --------- | ----------- | -------------------------------------------------------------------- |
| marketing                                                                                   | 566627429 | 16458236214 | G-GTM1TM0984 (new; old stream 16437085800 G-B8FMKFQCGD in 526706924) |
| budget                                                                                      | 566218074 | 16440256048 | G-4PWJM2848E                                                         |
| home                                                                                        | 526706924 | 13696961649 | G-9EH39WQP6E                                                         |
| quiz                                                                                        | 526706924 | 16436903298 | G-10C97YCP9F                                                         |
| lifebalance                                                                                 | 526706924 | 16436989648 | G-GRWNK02CK5                                                         |
| spzero                                                                                      | 526706924 | 16437079993 | G-JRSWNFSKVT                                                         |
| networth                                                                                    | 526706924 | 16437093912 | G-7YGYJDJPC7                                                         |
| buzzer                                                                                      | 526706924 | 16437101509 | G-KCCBB49XFT                                                         |
| calculator                                                                                  | 526706924 | 16437101857 | G-STJNB940VW (not in dashboard: SPZero-only)                         |
| Streams also receive staging/pages.dev/localhost traffic, so filter by hostName too (done). |

Cloudflare Web Analytics: automatic (zone-level) sites `3fe587aecab1414196ed58c437297981`
(lifesmartfinance.com, covers all subdomains) and `b7083424da3a4abc90a41ae667b5ac70`
(lifesmart.live). Query by `requestHost`.

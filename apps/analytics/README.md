# analytics app (analytics.lifesmartfinance.com)

Internal all-apps analytics dashboard for LifeSmart: GA4 visitors and events,
Cloudflare Web Analytics visits, and marketing enquiry aggregates. Staff only
(`analytics.view`). Design: [`docs/adr/0001-analytics.md`](../../docs/adr/0001-analytics.md)
and [`docs/infrastructure/analytics.md`](../../docs/infrastructure/analytics.md).

Cloudflare Worker (Hono) serves the JSON API under `/api` and the React UI from
static assets. It is a standalone npm project (like Accounts), not part of the
root workspaces.

## Screens

| Route                          | Who sees it                                                    |
| ------------------------------ | -------------------------------------------------------------- |
| `/` (signed out)               | Sign-in with LifeSmart SSO                                     |
| `/` (signed in, no permission) | No-access explanation                                          |
| `/`                            | Overview: suite KPIs, trend, per-app cards, enquiry totals     |
| `/apps/:id?range=7\|28\|90`    | Per-app KPIs, trend, conversions, top pages, events, enquiries |

Local UI previews (development builds only): `/?preview=sign-in`, `/?preview=no-access`.

## Develop

```sh
cd apps/analytics
npm ci
cp .dev.vars.example .dev.vars   # AUTH_MODE=dev + DEMO_MODE=auto|on
npm run dev                      # Worker + built UI on http://localhost:8787
# or, for Vite HMR against a running Worker API:
npm run dev:ui                   # http://localhost:5173 (proxies /api → :8787)
```

`AUTH_MODE=dev` only works on localhost and grants a local session with access.
`DEMO_MODE=on` (or `auto` without GA/CF/D1 credentials) serves deterministic
demo numbers and labels every response with source badges.

```sh
npm run typecheck
npm test
npm run build
```

From the monorepo root: `npm run setup` (installs this app and copies `.dev.vars`),
`npm run dev:analytics`, `npm run release:analytics`.

Check every app's Analytics API (health, then the dashboard's own keys, no secret values printed):

```sh
npm run check:app-apis
```

## Deploy / staging (not done by this branch)

1. Register the OIDC client against Accounts staging:
   `npm run sso:add-client -- --env staging --app analytics --origin https://analytics-staging.lifesmartfinance.com`
2. Apply `apps/accounts/migrations/0007_analytics_view.sql` on Accounts staging Neon,
   then redeploy Accounts so the permission catalogue includes `analytics.view`.
3. Deploy `lifesmart-analytics-staging` (`npm run deploy:staging` from this app),
   set Worker secrets (`SESSION_SECRET`, SSO client id/secret, optional GA/CF),
   and attach the custom domain.
4. Production only after a GA4 service account has Viewer on properties
   `566627429`, `566218074` and `526706924`, with `DEMO_MODE=off`.

Do not commit secrets. Measurement IDs and property/stream IDs in `worker/config.ts`
are public.

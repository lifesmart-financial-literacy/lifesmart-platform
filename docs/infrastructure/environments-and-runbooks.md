# Environments, flags and runbooks

## Environments

Most apps have a dedicated staging site and a production site (see the
[suite map](./suite-map.md)). Exceptions:

- **Life Balance** and the **calculator** have no separate staging deployment;
  Home's launcher points both environments at the production URL.
- **Financial Quiz** production and staging are fully isolated: different
  Workers, different Firebase projects, different accounts. A staging banner
  shows on the staging site.
- **Accounts** staging uses a different cookie prefix and a different Neon
  project.
- **Home** treats `home.lifesmartfinance.com` as production when
  `VITE_SUITE_ENV` is unset; every other host (localhost, `*.pages.dev`) is
  treated as staging for launcher URLs. `staging-home.lifesmartfinance.com`
  is a live `*.lifesmartfinance.com` host, so the accounts cookie _can_
  reach it. It is a **separate** Cloudflare Pages project
  (`lifesmart-home-staging`), not an alias of `lifesmart-home`. The live
  bundle is built with `VITE_ACCOUNTS_URL=staging` (and `VITE_SSO_ENABLED=true`).
  Production stays on project `lifesmart-home`.

## Feature flags

### LifeSmart SSO

See [auth and SSO](./auth-and-sso.md). One flag per app per environment.
Turning it off hides the button only.

### Buzzer Money and Life

Classroom activities that bring Life Balance and Net Worth into
LifeSmart.live (lesson pack `money-and-life`). They can be toggled
**globally** and **per teacher**.

- Flag key: `money-and-life`.
- Global row: `featureFlags` table; staff API lists and updates it.
- Per-teacher override: `teacherFeatureFlags`, exposed as
  `moneyAndLifeOverride` (`inherit` / on / off) on the teacher profile and
  in `/staff` school views.
- Implementation: `apps/api/src/features/feature-flags.ts`.
- Product notes: Buzzer `docs/product/money-and-life.md`.

### Financial Quiz game grants

Non-admin teacher accounts only see games they have been granted in the
Financial Quiz admin console (Finance Quest, School Quiz, School Starter,
Adult Simulation, and the original quiz games). Admins see all games.
There is no wrangler flag for this - it is access data in Firestore.

### Marketing Turnstile

`TURNSTILE_ENABLED` is `"false"` in wrangler for production and staging
(client deferred Turnstile). Honeypot and rate limits remain active.

### Buzzer access enforcement

`ACCESS_ENFORCEMENT` is a local/dev concern (missing is treated as on;
local example sets `off`). Staging and production stay on. Teachers still
need to be on the access list even when using SSO.

## Local run (short)

| App            | Command                                                                                             | Notes                                                |
| -------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Accounts       | `cd apps/accounts && npm ci && cp .dev.vars.example .dev.vars && npm run db:migrate && npm run dev` | http://localhost:8787. Empty `COOKIE_DOMAIN` locally |
| Buzzer         | `npm run setup` then `npm run dev`                                                                  | Web 5173, API 8787, `/api` proxied. Dev DB only      |
| Financial Quiz | `npm run dev` (Vite)                                                                                | Fill `.env` from `.env.example`                      |
| Net Worth      | `npm run dev`                                                                                       | Web + API together                                   |
| SPZero         | `cd website && npm run dev` / `npm run dev:api`                                                     | See `docs/ENVIRONMENT_CONFIGURATION.md`              |
| Marketing      | `npm run dev`                                                                                       | Next.js; `.dev.vars` for form email                  |
| Home           | `npm run dev` or `npm start`                                                                        | Vite; `.env` from `.env.example`                     |
| Life Balance   | `npm start`                                                                                         | CRA dev server                                       |
| Calculator     | `npm run dev`                                                                                       | Vite                                                 |

Do not point local config at production databases. Do not run
`db:clean-test-data` against Buzzer staging.

## Runbooks

### Deploy when Actions is down

1. Fetch and check out the latest default branch on the desktop.
2. Use the npm / wrangler commands in [CI/CD](./ci-cd.md).
3. For Financial Quiz production, pass `--var LIFESMART_SSO_ENABLED:true`.
4. Smoke the health URL or a signed-in path before you walk away.
5. Record the new and previous Worker version ids so a rollback is easy.

### Roll back a Worker

```powershell
npx wrangler deployments list --env production   # or --env staging, or --env= for FQ prod
npx wrangler rollback <VERSION> --env production
```

### Turn SSO off quickly

Set the app flag to `"false"` and redeploy (rebuild Home). Or disable the
OIDC client: `npm run sso:remove-client -- --env production --app <app> --disable --yes`.

### Rotate a leaked database password

Reset the role in the Neon console (do not paste the new URL into chat).
Update the Cloudflare secret (`DATABASE_URL`, `POSTGRES_URL`, or
`STAFF_DATABASE_URL` as appropriate) and any local `.dev.vars` /
`.dev.vars.production`. For SPZero the role name in ops notes is
`spzero_owner`.

### Firestore rules (Financial Quiz)

`npm run firebase:deploy:staging` or `firebase:deploy:prod`. This is
independent of the Worker deploy.

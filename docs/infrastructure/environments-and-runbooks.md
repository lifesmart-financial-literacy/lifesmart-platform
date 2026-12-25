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

### The status page says Accounts is down

You get a message within about two minutes, with the reason. [apps/status](../../apps/status/README.md)
says how it checks.

1. Open <https://accounts.lifesmartfinance.com/api/health/ready>. It names what is wrong.
   - **database:** look at Neon's own status page, and whether the project is paused or out of its
     allowance.
   - **schema:** a release went out without its migrations. Run them, or roll back.
   - **config:** a setting is missing. Admin, System says which.
   - **No answer at all:** look at Cloudflare's status page, then at the last deploy.
2. If a release went out in the last hour, roll back first and find out why afterwards.
3. Say something on the status page. People wait more calmly when they know.
4. When it is over, take the notice down and write down what happened.

If the message only says "wrong issuer", people can still open Accounts, but no app will let them in.
Somebody changed `ACCOUNTS_URL`.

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

### Emergency access to accounts (nobody can get into admin)

Set up once, and check it twice a year:

1. Make two owner accounts that nobody uses day to day. Give each a long random password and its
   own hardware security key.
2. Seal each password and key together. Keep the two envelopes in different buildings.
3. Add both under **Admin, Access reviews, Emergency accounts** and write down where they are kept.

In an emergency:

1. Take one envelope. Sign in at the accounts site with the password, then the key.
2. Every owner is emailed straight away and the sign-in goes in the audit log and to
   `ERROR_WEBHOOK_URL`. That is expected. If it was not you, treat it as a break-in: disable the
   account, sign it out everywhere, and start the incident runbook.
3. Fix the problem: give someone back their access level, reset their two-step sign-in, or turn off
   an organisation's rules.
4. Sign out, change the password, seal it again, and write down what happened.

Admin shows "Try signing in" when an account has not been used for 180 days. Sign in, sign out, done.

If both envelopes are lost, someone with the production database URL can run
`npm run sso:make-admin` or `npm run sso:mfa-reset` from `apps/accounts`.

### Access reviews

A review opens by itself every 90 days and lists everyone with owner or admin access. Owners have
14 days to press **Still needed** or change the person's access. Nobody can confirm their own while
there is another owner. Past reviews can be exported from the same page.

### Audit log: "does not match"

Each row's hash covers the row before it, and once a day the Worker signs the newest one with a key
that is not in the database. If the check fails, someone changed the table directly.

1. Do not run the retention job or restore over the table. Take a Neon branch of the database now.
2. Note the row number from **Admin, System**. Compare rows from there with the copy in your SIEM
   or the R2 archive (`audit/<first>-<last>.ndjson`), which hold the original hashes.
3. Rotate the database password (above) and look at who could have had it.
4. Keep the branch. The check stays red on purpose until the finding is dealt with.

To keep a second copy, set `AUDIT_STREAM_URL` (var) and `AUDIT_STREAM_SECRET` (secret) for an HTTP
collector, and bind an R2 bucket as `AUDIT_ARCHIVE`. Give the bucket a lock rule so nobody can
delete from it. New rows are sent every hour, and retention never removes a row that has not
arrived yet.

### A new version of the terms or privacy policy

Publish the wording on the website first, then add the version under **Admin, Policies**. Tick
"Ask everyone to agree again" only when the change matters to people. The data processing agreement
works the same way for organisations: an owner agrees under Settings in their portal.

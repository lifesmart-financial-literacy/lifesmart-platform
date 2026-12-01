# Suite map

GitHub org: [lifesmart-financial-literacy](https://github.com/lifesmart-financial-literacy).
Default branch is `master`, except **lifesmart-platform**, which uses `main`.

The public marketing site is the apex of `lifesmartfinance.com`. The signed-in
hub is [Home](https://home.lifesmartfinance.com). Classroom lessons run on
[LifeSmart.live](https://lifesmart.live) (the Buzzer repo). Most other tools
are subdomains of `lifesmartfinance.com`.

## Apps

| App | Production | Staging | Repo | Stack | Data | Auth |
| --- | ---------- | ------- | ---- | ----- | ---- | ---- |
| Marketing site | [lifesmartfinance.com](https://lifesmartfinance.com) (www redirects to apex) | [marketing-staging.lifesmartfinance.com](https://marketing-staging.lifesmartfinance.com) | [Marketing-Site](https://github.com/lifesmart-financial-literacy/Marketing-Site) | Next.js on a Cloudflare Worker (OpenNext) | None (contact form emails via Resend) | None |
| LifeSmart Home | [home.lifesmartfinance.com](https://home.lifesmartfinance.com) | [staging-home.lifesmartfinance.com](https://staging-home.lifesmartfinance.com) (separate Cloudflare Pages project `lifesmart-home-staging`, desktop `wrangler pages deploy` of a prebuilt `build/`, built with `VITE_ACCOUNTS_URL=staging`). Previews: `lifesmart-home.pages.dev` | [LifeSmart-Home](https://github.com/lifesmart-financial-literacy/LifeSmart-Home) | Vite + React on Cloudflare Pages (`lifesmart-home`) | Firebase project `lifesmart-home` (Auth + Firestore) | Existing Firebase email / Google / Apple / login codes, plus SSO via the Firebase bridge |
| Accounts | [accounts.lifesmartfinance.com](https://accounts.lifesmartfinance.com) | [staging-accounts.lifesmartfinance.com](https://staging-accounts.lifesmartfinance.com) | [lifesmart-platform](https://github.com/lifesmart-financial-literacy/lifesmart-platform) `apps/accounts` | Cloudflare Worker, Hono, Better Auth | Neon projects `lifesmart-accounts` / `lifesmart-accounts-staging` | Email + password, Google (when redirect URIs are set), session cookie on `.lifesmartfinance.com` |
| LifeSmart.live (Buzzer) | [lifesmart.live](https://lifesmart.live), also www.lifesmart.live and [buzzer.lifesmartfinance.com](https://buzzer.lifesmartfinance.com) | [staging.lifesmart.live](https://staging.lifesmart.live), also [buzzer-staging.lifesmartfinance.com](https://buzzer-staging.lifesmartfinance.com) | [Buzzer](https://github.com/lifesmart-financial-literacy/Buzzer) | Vite web app + Cloudflare Worker (`lifesmart-production` / `lifesmart-staging`) with a Durable Object for the live classroom | Neon project `Buzzer`, branches `production` / `staging` / `development` | Existing teacher magic link / OTP / Better Auth, plus SSO via OIDC. Pupils join with a code and have no accounts |
| Financial Quiz | [financial-quiz.lifesmartfinance.com](https://financial-quiz.lifesmartfinance.com) | [staging.financial-quiz.lifesmartfinance.com](https://staging.financial-quiz.lifesmartfinance.com) | [Financial-Quiz](https://github.com/lifesmart-financial-literacy/Financial-Quiz) | Vue 3 on a Cloudflare Worker (`lifesmart-american` / `lifesmart-american-staging`) | Firebase `lifesmart-investing-tool` (prod) and `lifesmart-investing-staging` (staging) | Existing email / Google / access codes, plus SSO via the Firebase bridge |
| Balinca | [balinca.lifesmartfinance.com](https://balinca.lifesmartfinance.com) (Pages alias `lifesmart-balinca.pages.dev`). Previous host [balinca.onrender.com](https://balinca.onrender.com) is still live, auto-deploy off | None (Humza confirmed this app does not need staging) | [balinca](https://github.com/lifesmart-financial-literacy/balinca) (copied from public [Hum2a/balinca](https://github.com/Hum2a/balinca); original kept) | Create React App (React 19) on Cloudflare Pages (`lifesmart-balinca`), production branch `master` | Firebase `lifesmart-investing-tool` (the same production project as Financial Quiz) | Existing email / Google / Apple. SSO flag `REACT_APP_LIFESMART_SSO_ENABLED` exists and defaults to off |
| Net Worth Tool | [networthtool.lifesmartfinance.com](https://networthtool.lifesmartfinance.com) | [networthtool-staging.lifesmartfinance.com](https://networthtool-staging.lifesmartfinance.com) | [networth-tool](https://github.com/lifesmart-financial-literacy/networth-tool) | Vite web Worker + API Worker | Neon project `LifeSmart Networth Tool`, branches `production` / `staging` (a `development` branch exists but is archived) | Existing password / Google / Better Auth, plus SSO via OIDC. Stripe is already wired in this app |
| Life Balance | [lifebalance.lifesmartfinance.com](https://lifebalance.lifesmartfinance.com) | No separate staging; the hub also points staging at production | [Lifebalance](https://github.com/lifesmart-financial-literacy/Lifebalance) | Create React App, static hosting on Cloudflare Pages (project `lifebalance`, dashboard Git integration on `master`) | None (client-only) | None |
| Calculator | [spzero-widget.lifesmart.workers.dev](https://spzero-widget.lifesmart.workers.dev) | Same Worker (no separate staging) | [lifesmart-calculator](https://github.com/lifesmart-financial-literacy/lifesmart-calculator) | Vite + React, Cloudflare Worker `spzero-widget` with `workers_dev` and no custom domain in `wrangler.jsonc` | None (client-only) | None |
| SPZero | [spzero.lifesmartfinance.com](https://spzero.lifesmartfinance.com) | [spzero-staging.lifesmart.workers.dev](https://spzero-staging.lifesmart.workers.dev) | [spzero](https://github.com/lifesmart-financial-literacy/spzero) | Vite + Cloudflare Worker (`spzero` / `spzero-staging`) | Postgres on Neon, outside the LifeSmart, personal, KERBSIDE and Bgr8 orgs (it remains in a partner org; the project name and id are not in the repo). R2 buckets `spzero-assets-prod` / `spzero-assets` | Existing magic link / Better Auth, plus SSO via OIDC |

The Accounts Worker names are `lifesmart-accounts` and `lifesmart-accounts-staging`.
Buzzer also has a preview Worker `lifesmart-previews` on [preview.lifesmart.live](https://preview.lifesmart.live).

API hosts used by Net Worth: `api-networthtool.lifesmartfinance.com` and
`networthtool.lifesmartfinance.com/api/*` (production);
`api-networthtool-staging.lifesmartfinance.com` and
`networthtool-staging.lifesmartfinance.com/api/*` (staging).

## How the apps link

Home is the launcher. Defaults come from
`src/lib/suiteManifest.js` in LifeSmart-Home. An admin-saved Firestore document
(`SystemSettings/toolConfig`) can override those defaults.

**Teacher Hub** is an in-Home screen at `/teacher`
(`https://home.lifesmartfinance.com/teacher`). It lists the suite apps by
section (run a class, hands-on tools, more from LifeSmart) using the same
manifest URLs. It does not yet ingest results from other apps.

**Internal Home routes** (not separate repos):

- `/adult-quiz` - Adult Quiz
- `/budget-tool` - Budget Tool
- `/investment-calculator` - present in the manifest but **disabled**
- `/admin/*` - Home admin (users, tool config, login codes, and so on)

**Redirects from Home:**

- `/life-balance` forwards to [lifebalance.lifesmartfinance.com](https://lifebalance.lifesmartfinance.com)
- `/finance-quest` and `/finance-quest/*` send people to Financial Quiz `/finance-quest`
- `/quiz` and `/quiz-landing` send people to Financial Quiz `/quiz-landing`

**Financial Quiz games** (after the port from Home):

- `/finance-quest` - Finance Quest
- `/quiz-landing` - version picker for School Quiz, School Starter and Adult Simulation

**Marketing** is the public brochure site. It does not sign people in. Links out
to Home and the other tools as designed on each page.

## Naming notes

- The product name for the classroom app is **LifeSmart.live**. The GitHub repo
  is still called **Buzzer**. Worker names start with `lifesmart`.
- Financial Quiz Workers are still named `lifesmart-american` (a previous
  product name). The public hostname is `financial-quiz.lifesmartfinance.com`.
- The calculator Worker is named `spzero-widget` for historical reasons. It is
  not the SPZero app.
- Balinca is a Saudi-localised, client-branded Financial Quiz (pre-Vue Create React App). It is a separate Pages app, not a version inside the current Financial Quiz repo.
- Older docs may mention LifeSmart-NA, Hum2a/Buzzer, Render, or
  `lifesmart-calculator.com`. Those are stale. See [hosting](./hosting.md).

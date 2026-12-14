# Hosting

The suite runs on **Cloudflare**. There is no current production use of Vercel,
Netlify or GitHub Pages. **Render is being retired** (the old simulation
services and `simulation.lifesmartfinance.com`). Do not add new Render services
or document Render as a live host.

## Zones

| Zone                   | What it serves                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lifesmartfinance.com` | Marketing (apex + www), Home, Accounts, Financial Quiz, Balinca, Net Worth, Life Balance, SPZero, Budget Tool, Keep the Cafe Open, and most staging hosts |
| `lifesmart.live`       | LifeSmart.live (Buzzer) production, staging, www and preview                                                                                              |

Some wrangler files pin a Cloudflare `account_id` so a desktop login that can
see more than one account cannot deploy to the wrong one (for example
Financial Quiz and Marketing-Site). The LifeSmart account is the one those
pins refer to.

## Workers vs Pages

| Style                                                            | Used by                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare Worker with static assets (SPA fallback)              | Financial Quiz, Marketing (OpenNext), Calculator, SPZero, Keep the Cafe Open (`lifesmart-cafe`), Accounts (no static marketing site; HTML sign-in pages are rendered by the Worker)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Worker + separate Vite dev/build, assets bundled into the Worker | Buzzer (`apps/api` Worker serves the web build), Net Worth (separate web and API Workers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Cloudflare Pages                                                 | Home production (project `lifesmart-home`, output dir `build`, dashboard Git integration on `master`, plus desktop `wrangler pages deploy`); Home staging (separate project `lifesmart-home-staging`, custom domain `staging-home.lifesmartfinance.com`, desktop `wrangler pages deploy` of a prebuilt `build/` with `VITE_ACCOUNTS_URL=staging` - not an alias of production); Life Balance (project `lifebalance`, custom domain `lifebalance.lifesmartfinance.com`, dashboard Git integration on `master` from `lifesmart-financial-literacy/Lifebalance`, build `npm install && npm run build`, output `build/`, preview deployments on); Budget tool (projects `lifesmart-budget` / `lifesmart-budget-staging`); Balinca (project `lifesmart-balinca`, custom domain `balinca.lifesmartfinance.com`, production branch `master`, desktop `wrangler pages deploy` of a prebuilt `build/`; no staging project) |

Custom domains are declared as `custom_domain = true` routes in wrangler, or
attached in the Cloudflare dashboard for Pages (Home's `DEPLOY.md` says the
Home domain is attached under Workers & Pages → `lifesmart-home` → Custom
domains).

## Bot Fight Mode

Bot Fight Mode is **on** for the LifeSmart zones and should stay on. It can
return **403** to scripted health checks that hit a custom domain.

CI and probes should:

1. Prefer the `workers.dev` URL when the environment exposes one.
2. Treat a 403 from a custom domain as an expected Bot Fight Mode response,
   not a failed deploy, unless a signed-in browser also cannot load the site.

A Marketing-Site CI change was added specifically for this
(`ci/health-check-bot-fight-mode`).

## Previews

- Buzzer: `npm run preview:deploy` → Worker `lifesmart-previews` on
  `preview.lifesmart.live`.
- SPZero: `deploy:preview` / `deploy:branch` produce `*.workers.dev` URLs.
- Home: Cloudflare Pages preview URLs on `*.pages.dev`. These **cannot** see
  the shared accounts cookie (it is scoped to `.lifesmartfinance.com`).
- Calculator: only the `workers.dev` URL is configured.

## Stale hosts (do not use)

| Host or platform                                              | Status                                                                                                   |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Render services `lifesmart` and `lifesmart-na`                | Being deleted. Do not redeploy there                                                                     |
| `balinca.onrender.com`                                        | Previous Balinca host, still live, auto-deploy off. Current production is `balinca.lifesmartfinance.com` |
| `simulation.lifesmartfinance.com`                             | DNS record is being removed                                                                              |
| `lifesmart-calculator.com` and `api.lifesmart-calculator.com` | Appear in old calculator docs; the live widget is `spzero-widget.lifesmart.workers.dev`                  |
| Firebase Hosting for Financial Quiz                           | The site itself is on a Cloudflare Worker. Firebase is still used for Auth and Firestore only            |
| `lifesmart.humza.website`                                     | Historical. Not a current suite URL                                                                      |

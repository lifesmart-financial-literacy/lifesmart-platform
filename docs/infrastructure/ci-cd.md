# CI/CD, deploys and Dependabot

## Current operating mode (November 2026)

GitHub Actions is **blocked by a billing / spending-limit error**. Until that
is fixed:

- Do not rely on Actions to test, deploy or publish.
- **Deploy from the desktop** with a logged-in Wrangler
  (`npx wrangler login`, or `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`
  in the environment). The token used by GitHub historically lacked the
  `lifesmart.live` zone; desktop login uses the LifeSmart Cloudflare account.
- **Do not cut new release versions or tags** until asked. Several production
  deploy scripts normally only accept `vX.Y.Z` tags (notably Financial Quiz
  `npm run deploy:prod`). In this period, production is deployed by building
  `master` (or `main`) and running `wrangler deploy` by hand.

When Actions is unblocked, the workflows listed in each repo will apply
again. Reusable workflows live in this repo: see
[reusable-workflows.md](../reusable-workflows.md).

## Checking before a push

`npm run ci:local` runs GitHub's checks on a clean copy of the last commit. With `-- --quick` it only
checks that `npm ci` will work, which takes seconds.

If a lock file is refused as out of sync, GitHub's npm 10 wants entries that a newer npm leaves out.
In that app's folder, run `npx npm@10 install --package-lock-only` and commit the result.

## Typical deploy commands (desktop)

Always work from a clean checkout of the latest default branch. Prefer each
repo's npm script so the right wrangler env and build flags are used.

| App            | Staging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Production                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts       | `cd apps/accounts && npm run ship -- staging` ([steps](./releases.md))                                                                                                                                                                                                                                                                                                                                                                                                                                 | `cd apps/accounts && npm run ship -- production`                                                                                                                                                                                   |
| LifeSmart.live | `npm run deploy:staging` (or `deploy:staging:full`)                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `npm run deploy:prod` (or `deploy:prod:full`)                                                                                                                                                                                      |
| Financial Quiz | `npm run deploy:staging`. Also `npm run firebase:deploy:staging` for rules/indexes                                                                                                                                                                                                                                                                                                                                                                                                                     | Build with production Firebase / GA vars, then `npx wrangler deploy --env= --var LIFESMART_SSO_ENABLED:true`. `npm run deploy:prod` only accepts tags, so do not use it while tags are paused. Also `npm run firebase:deploy:prod` |
| Net Worth      | `npm run deploy:staging` (web + API)                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `npm run deploy:production`                                                                                                                                                                                                        |
| SPZero         | `cd website && npm run deploy:staging`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `cd website && npm run deploy:production`                                                                                                                                                                                          |
| Marketing      | `npm run cf:deploy:staging`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `npm run cf:deploy`                                                                                                                                                                                                                |
| Home           | Staging: build with `VITE_ACCOUNTS_URL=staging` (and the other staging `VITE_*` flags), then `npx wrangler pages deploy build --project-name=lifesmart-home-staging`. Production: build with the production `VITE_*` flags, then `npm run deploy` (`wrangler pages deploy build --project-name=lifesmart-home`). Production may also auto-deploy from the dashboard Git integration - avoid double deploys. Staging is a separate Pages project with no Git source; it is ad-hoc wrangler deploys only |
| Life Balance   | No deploy script in the repo. The Cloudflare Pages Git integration on project `lifebalance` deploys `master` automatically (`npm install && npm run build`, output `build/`)                                                                                                                                                                                                                                                                                                                           |
| Calculator     | No separate staging. `npm run deploy` (`wrangler deploy`)                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Home SSO flags are **build-time**. A wrangler-only Pages upload of an old
`build/` folder will not pick up flag changes.

## Rollbacks

- Workers: from the app's wrangler directory,
  `npx wrangler rollback <VERSION> [--env <env>]`.
  Find `<VERSION>` with `npx wrangler deployments list [--env <env>]` or the
  Cloudflare dashboard. Do not reuse a version id from an old chat message
  without checking it is still the one you mean.
- Pages (Home, Life Balance): roll back the deployment in the Cloudflare
  dashboard (Workers & Pages → the project → Deployments).
- Financial Quiz Firestore rules are deployed separately; rolling back the
  Worker does not roll back rules. Redeploy the previous rules if needed.

## Dependabot

Two workflow files here look like duplicates and are not. `dependabot-auto-merge.yml` is the
reusable workflow every repo calls (`on: workflow_call`). `dependabot-automerge.yml` is this
repo's own thin caller (`on: pull_request_target`). Deleting either one stops auto-merge.

Each app has Dependabot plus an auto-merge workflow (many call the shared
template in this repo).

- **Patch and minor** updates are grouped and auto-merged once CI is green.
- **Major** updates are not auto-merged. They should be labelled or left
  ungrouped for a human (`needs-review`). Shared ignore rules hold majors
  for framework packages such as `react`, `vue`, `next`, `vite`, `wrangler`,
  `eslint` and `tailwindcss` - see `templates/github/dependabot.yml`.

While Actions billing is blocked, auto-merge will not run; Dependabot PRs
will pile up and still need a human for majors.

## GitHub environments and variables

Several repos use Actions **variables** (not secrets) for public config such
as `GA_MEASUREMENT_ID` and Firebase _web_ config names. Secret names are
listed in [secrets](./secrets.md). Home also has `SSO_ENABLED`,
`ACCOUNTS_URL` and `SSO_FIREBASE_PROJECT`.

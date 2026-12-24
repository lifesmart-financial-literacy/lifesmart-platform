# LifeSmart infrastructure

This is the canonical guide to how the LifeSmart suite is hosted, how the apps
connect, and where data, auth, analytics, email, secrets and deploys live.

App-specific pages live in each repo as `docs/LIFESMART-INFRASTRUCTURE.md` and
link here for the shared picture. If an app doc and this guide disagree, treat
this guide as the source of truth and open a docs PR.

Verified against the repos, Cloudflare, Neon and live sites on 29 November
2026 (Europe/London). The remaining gap is the SPZero Neon project name and
id, which sit in a partner org this workspace cannot list.

## Contents

| Page                                                               | What it covers                                                                     |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [Suite map](./suite-map.md)                                        | Every app, its URLs, repo, stack, and how Home / Teacher Hub / redirects link them |
| [Hosting](./hosting.md)                                            | Cloudflare Workers and Pages, zones, Bot Fight Mode                                |
| [Data](./data.md)                                                  | Neon projects in the LifeSmart org, Firebase projects                              |
| [Auth and SSO](./auth-and-sso.md)                                  | Accounts service, OIDC vs the Firebase bridge, flags, `sso:add-client`             |
| [Analytics](./analytics.md)                                        | Shared consent-gated package and GA4 measurement IDs                               |
| [Shared packages](./shared-packages.md)                            | GitHub Packages, tokens, analytics, auth-client, money-core                        |
| [Email](./email.md)                                                | Resend senders and secrets                                                         |
| [Stripe](./stripe.md)                                              | Payments (flag-gated; production billing off)                                      |
| [CI/CD](./ci-cd.md)                                                | GitHub Actions, desktop wrangler deploys, Dependabot, rollbacks                    |
| [Secrets](./secrets.md)                                            | Where each secret lives, by name only                                              |
| [Replacing secrets](./secret-rotation.md)                          | A runbook for each secret of the accounts app                                      |
| [Old paths, and when they go](./legacy.md)                         | What is left from before access levels and single sign-on                          |
| [Releases](./releases.md)                                          | How the accounts app ships, is tested and is put back                              |
| [Backups](./backups.md)                                            | How the accounts database is saved and restored                                    |
| [Environments, flags and runbooks](./environments-and-runbooks.md) | Staging vs production, feature flags, local run, rollback                          |
| [Glossary](./glossary.md)                                          | Terms used across the suite                                                        |

## Related guides in this repo

- [Add SSO to an app](../add-sso-to-an-app.md)
- [Accounts service README](../../apps/accounts/README.md)
- [SSO design](../adr/0001-single-sign-on.md)
- [Analytics design](../adr/0001-analytics.md)
- [Publishing packages](../publishing.md)
- [Reusable workflows](../reusable-workflows.md)
- [Design and motion](../design/README.md)

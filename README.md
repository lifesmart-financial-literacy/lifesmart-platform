# lifesmart-platform

Shared packages and reusable CI/CD for the LifeSmart suite (LifeSmart.live / Buzzer,
networth-tool, Life Balance, Financial Quiz, spzero, Home, Marketing-Site, calculator).

Apps keep their own repos and release schedules; this repo holds the pieces they share.

| Path                                  | What it is                                                            |
| ------------------------------------- | --------------------------------------------------------------------- |
| `packages/*`                          | Shared, framework-free packages published to GitHub Packages          |
| `apps/accounts/`                      | accounts.lifesmartfinance.com single sign-on Worker (own lockfile)    |
| `.github/workflows/ci-node.yml`       | Reusable Node CI (`workflow_call`)                                    |
| `.github/workflows/deploy-worker.yml` | Reusable Cloudflare Worker deploy (`workflow_call`)                   |
| `templates/github/`                   | Baseline Dependabot config, PR template and a starter caller workflow |
| `docs/`                               | How to use the workflows and publish packages                         |
| `docs/developers/`                    | Connect an app to LifeSmart accounts: start here                      |
| `docs/infrastructure/`                | Canonical suite infrastructure guide (hosting, data, SSO, deploys)    |
| `docs/LIFESMART-INFRASTRUCTURE.md`    | This repo's place in that guide (accounts service + packages)         |

## Connecting an app to LifeSmart accounts

Everything is in one place: [docs/developers](docs/developers/README.md).

## Getting started

```sh
npm run setup
npm run dev --prefix apps/accounts
```

`npm run setup` checks your Node and npm versions, installs the shared packages _and_ `apps/accounts` (it has its own lockfile), and creates `apps/accounts/.dev.vars` from the committed template without overwriting a file you already have. Then open http://localhost:8787.

Fill a Neon connection string for `lifesmart-accounts-staging` (or a dev branch) from the Neon console. Google sign-in needs the OAuth client from the Google Cloud console or the team password manager. Accounts is invite-only - ask the team for an invite.

Every LifeSmart app has the same `npm run setup` command. See [docs/onboarding.md](docs/onboarding.md).

Node 22 (`.nvmrc`), npm workspaces. After setup you can also run:

```sh
npm run check      # typecheck, lint, format check, tests, build
npm run ci:local   # GitHub's checks on a clean copy of the last commit (--quick: only the lock files)
npm run changeset  # when a published package changes
```

- TypeScript (strict, NodeNext), Vitest, ESLint 9 flat config + typescript-eslint, Prettier.
- Versioning with Changesets; see `docs/publishing.md`.
- Reusable workflows: see `docs/reusable-workflows.md`.
- Suite infrastructure: see `docs/infrastructure/` and `docs/LIFESMART-INFRASTRUCTURE.md`.

## Design and motion

The suite design and motion standard lives in [docs/design](docs/design/README.md).

## Repository docs

- [Contributing](CONTRIBUTING.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Security](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [Licence](LICENSE)

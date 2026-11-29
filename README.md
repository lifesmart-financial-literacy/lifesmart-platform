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
| `docs/infrastructure/`                | Canonical suite infrastructure guide (hosting, data, SSO, deploys)    |
| `docs/LIFESMART-INFRASTRUCTURE.md`    | This repo's place in that guide (accounts service + packages)         |

## Develop

Node 22 (`.nvmrc`), npm workspaces.

```sh
npm ci
npm run check      # typecheck, lint, format check, tests, build
npm run changeset  # when a published package changes
```

- TypeScript (strict, NodeNext), Vitest, ESLint 9 flat config + typescript-eslint, Prettier.
- Versioning with Changesets; see `docs/publishing.md`.
- Reusable workflows: see `docs/reusable-workflows.md`.
- Suite infrastructure: see `docs/infrastructure/` and `docs/LIFESMART-INFRASTRUCTURE.md`.

## Design and motion

The suite design and motion standard lives in [docs/design](docs/design/README.md).

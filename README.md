# lifesmart-platform

Shared packages and reusable CI/CD for the LifeSmart suite (LifeSmart.live / Buzzer,
networth-tool, Life Balance, LifeSmart-NA, spzero, Home, Marketing-Site, calculator).

This repo is a small npm-workspaces monorepo. Apps stay in their own repos and consume
what lives here:

| Path | What it is |
| --- | --- |
| `packages/*` | Shared, framework-free packages published to GitHub Packages |
| `.github/workflows/ci-node.yml` | Reusable Node CI workflow (`workflow_call`) |
| `.github/workflows/deploy-worker.yml` | Reusable Cloudflare Worker deploy workflow (`workflow_call`) |

See the package READMEs and `docs/` once the first PRs land.

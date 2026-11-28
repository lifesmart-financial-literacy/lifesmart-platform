# Reusable workflows

Two `workflow_call` workflows live in `.github/workflows/`. App repos call them instead of
copying CI YAML. A starter caller is in `templates/github/ci.yml`.

## Access from other repos

This repo is private. For other repos in the org to call its workflows, an admin must set
**Settings -> Actions -> General -> Access -> "Accessible from repositories in the
'lifesmart-financial-literacy' organization"** on lifesmart-platform.

## `ci-node.yml`

Checkout, Node from `.nvmrc` (or `node-version`), `npm ci`, then any of format / lint /
typecheck / test / build. Each step input is the _name_ of an npm script; pass `""` to skip.

| Input               | Default  | Notes                                                             |
| ------------------- | -------- | ----------------------------------------------------------------- |
| `node-version`      | `""`     | Overrides `node-version-file`                                     |
| `node-version-file` | `.nvmrc` | Relative to `working-directory`                                   |
| `working-directory` | `.`      |                                                                   |
| `install-command`   | `npm ci` |                                                                   |
| `format-script`     | `""`     | e.g. `format:check`                                               |
| `lint-script`       | `lint`   |                                                                   |
| `typecheck-script`  | `""`     |                                                                   |
| `test-script`       | `test`   |                                                                   |
| `build-script`      | `""`     |                                                                   |
| `github-packages`   | `false`  | Auth npm to GitHub Packages for `@lifesmart-financial-literacy/*` |

## `deploy-worker.yml`

Decides the target from the triggering ref, then deploys with Wrangler inside a GitHub
Environment of the same name:

| Trigger                                     | Target             | Wrangler env                                  |
| ------------------------------------------- | ------------------ | --------------------------------------------- |
| push to `staging-branch` (default `master`) | `staging`          | `wrangler-env-staging` (default `staging`)    |
| push of tag `vX.Y.Z`                        | `production`       | `wrangler-env-production` (default top-level) |
| anything else                               | none (job skipped) |                                               |

Steps: **secret preflight** (fails fast and names any missing secret/var, never prints
values) -> optional exported secrets -> install -> optional build (`DEPLOY_TARGET` is set)
-> `wrangler deploy` -> optional health check with retries (a persistent 403 from
Cloudflare bot protection is a warning, not a failure).

Callers must pass `secrets: inherit` so `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`
and any `expose-secrets` are visible. Environment secrets are read automatically because
the deploy job runs in the environment.

Always put the deploy job behind `needs: ci` in the caller so staging only deploys from a
green master.

## Shared Dependabot and PR template

GitHub has no cross-repo include for `dependabot.yml`, so `templates/github/` holds the
baseline copy. The PR template can be made org-wide by putting it in an org `.github`
repo (`lifesmart-financial-literacy/.github`); until then copy it per repo.

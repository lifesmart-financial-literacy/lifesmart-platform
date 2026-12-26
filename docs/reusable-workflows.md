# Reusable workflows

Three `workflow_call` workflows live in `.github/workflows/`. App repos call them instead of
copying CI or auto-merge YAML. Starter callers are in `templates/github/`.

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

## `dependabot-auto-merge.yml`

Auto-merges low-risk Dependabot PRs once CI is green. A starter caller is in
`templates/github/dependabot-automerge.yml`. The caller must use `pull_request`
and grant `contents: write`, `pull-requests: write`, `issues: write`, `checks: read`,
`statuses: read` and `actions: read`. Do not use `pull_request_target`: GitHub blocks it on
public repos by default. Dependabot's branches are in the repo itself, so `pull_request` still gets
a token that can merge, while pull requests from forks only get a read-only one.

| Input           | Default  | Notes                                                           |
| --------------- | -------- | --------------------------------------------------------------- |
| `merge-method`  | `squash` | `squash`, `merge`, or `rebase`                                  |
| `ignore-checks` | `""`     | Comma-separated check or workflow names to ignore while waiting |

Policy:

- npm (and other non-Actions) semver **patch** and **minor**, including grouped
  minor+patch PRs, are squash-merged once checks pass
- GitHub Actions updates, including action majors such as `actions/checkout` v4 to
  v7, are treated the same because CI will catch a broken workflow
- Any group that includes a non-Actions semver **major** is labelled `needs-review`,
  commented on, and left open

The job never checks out PR code. It classifies the PR with
`dependabot/fetch-metadata`, then either holds it or waits for checks and merges.

Native **Allow auto-merge** plus branch protection / rulesets with required status
checks would let `gh pr merge --auto` wait for CI without holding a runner. Private
repositories on GitHub Free cannot enable branch protection or Allow auto-merge.
When required checks are not configured, this workflow polls `gh pr checks` itself
and only merges after at least one passes and none fail. If the checks cannot be read, or none appear
within 90 seconds, the pull request is left open. `scripts/dependabot-auto-merge.test.mjs` tests this.
If required checks are later added, it uses `--auto` instead.

## Shared Dependabot and PR template

GitHub has no cross-repo include for `dependabot.yml`, so `templates/github/` holds the
baseline copy. It uses a **weekly Monday** schedule and groups patch/minor updates (and
all Actions updates) to cut PR volume. Framework majors stay ungrouped so they can be
held for review. The PR template can be made org-wide by putting it in an org `.github`
repo (`lifesmart-financial-literacy/.github`); until then copy it per repo.

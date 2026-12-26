# :handshake: Contributing to LifeSmart Platform

<p>
  <a href="README.md"><img alt="LifeSmart Platform" src="https://img.shields.io/badge/LifeSmart-Platform-14616e?style=flat-square" /></a>
  <a href="https://github.com/lifesmart-financial-literacy/lifesmart-platform/pulls"><img alt="Pull requests" src="https://img.shields.io/badge/PRs-welcome-0f766e?style=flat-square" /></a>
  <a href="https://github.com/lifesmart-financial-literacy/lifesmart-platform/actions"><img alt="GitHub Actions" src="https://img.shields.io/badge/CI-GitHub%20Actions-181717?style=flat-square&logo=github&logoColor=white" /></a>
  <a href="docs/publishing.md"><img alt="Changesets" src="https://img.shields.io/badge/Releases-Changesets-7c3aed?style=flat-square" /></a>
</p>

Thanks for helping improve the shared platform behind the LifeSmart suite. This guide keeps
changes small, tested and safe to ship.

## :round_pushpin: On this page

- [Branch and PR flow](#branch-and-pr-flow)
- [Local quality bar](#local-quality-bar)
- [UI and motion](#ui-and-motion)
- [Security and conduct](#security-and-conduct)
- [Before you open a pull request](#before-you-open-a-pull-request)

---

<a id="branch-and-pr-flow"></a>

## :seedling: Branch and PR flow

1. Branch from `main`.
2. Make one focused change with a clear description of what changed and how you tested it.
3. Add a [changeset](.changeset/README.md) when you change a published package in `packages/*`.
4. Open a pull request and keep it up to date with the checks.

> [!NOTE]
> Pull requests only. Do not push directly to the default branch, merge without review or
> deploy from a working tree.

<details>
<summary><strong>:clipboard: What makes a good pull request?</strong> (click to expand)</summary>

<br />

- [ ] The description says **why** the change is needed, not only what files changed.
- [ ] Screenshots or a short recording are attached for visible UI changes.
- [ ] The change has tests where the behaviour can be tested.
- [ ] Any new copy follows the wording guide and contains no em dash.
- [ ] Secrets, tokens and personal data are nowhere near the diff.

</details>

<a id="local-quality-bar"></a>

## :test_tube: Local quality bar

From the repository root:

```sh
npm ci
npm run check        # typecheck, lint, format check, tests and build
npm run ci:local     # GitHub checks on a clean copy of the last commit
```

`apps/accounts` is a standalone npm project with its own lockfile. Test it from inside the
folder:

```sh
cd apps/accounts
npm test
npm run typecheck
npm run test:e2e
npm run test:visual
```

> [!TIP]
> `npm run ci:local -- --quick` checks only that both lock files install. It is a fast
> pre-flight before a full run.

### Useful checks

| Command                               | Checks                                                  |
| ------------------------------------- | ------------------------------------------------------- |
| `npm run check`                       | TypeScript, ESLint, Prettier, Vitest and build          |
| `npm run lint`                        | ESLint plus no em dashes and dependency versions        |
| `npm run format:check`                | Prettier across the repository                          |
| `npm run ci:local`                    | Reproduces GitHub's checks on a clean copy              |
| `npm run test --prefix apps/accounts` | Accounts unit, Postgres, MCP and browser-adjacent tests |

<a id="ui-and-motion"></a>

## :art: UI and motion

LifeSmart apps share one design and motion standard: shadcn/ui (or shadcn-vue), Motion,
LifeSmart tokens and accessible micro-interactions.

> [!IMPORTANT]
> Read the canonical guide before changing UI:
> [docs/design/README.md](docs/design/README.md). The short agent rule lives in
> `.cursor/rules/lifesmart-ui.mdc`.

- Respect `prefers-reduced-motion`.
- Animate `transform` and `opacity` only.
- Use token durations and easings; do not invent one-off values.
- Prefer skeletons to spinners.
- Add page transitions and button/card micro-interactions.
- Make focus visible on every interactive control.

The accounts app shows every component and state on one staff page at `/admin/design`. Build
pages from [`apps/accounts/src/ui/kit.tsx`](apps/accounts/src/ui/kit.tsx) rather than writing
parallel components.

<a id="security-and-conduct"></a>

## :shield: Security and conduct

- **Security:** report vulnerabilities privately. See [SECURITY.md](SECURITY.md).
- **Conduct:** treat every contributor with respect. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **Changelog:** published packages record releases in their own changelog. See
  [CHANGELOG.md](CHANGELOG.md).

> [!CAUTION]
> Never commit `.dev.vars`, OAuth client secrets, Neon connection strings or API tokens.

<a id="before-you-open-a-pull-request"></a>

## :white_check_mark: Before you open a pull request

- [ ] The branch is based on `main`.
- [ ] `npm run check` passes.
- [ ] Accounts-specific checks pass when `apps/accounts` changed.
- [ ] A changeset exists if a published package changed.
- [ ] Docs are updated and contain no em dash.
- [ ] The PR description explains what changed and how it was tested.

---

<p>
  <a href="README.md"><img alt="Back to README" src="https://img.shields.io/badge/Back-README-14616e?style=flat-square" /></a>
  <a href="docs/README.md"><img alt="Documentation" src="https://img.shields.io/badge/Docs-start%20here-0f766e?style=flat-square" /></a>
  <a href="SECURITY.md"><img alt="Security" src="https://img.shields.io/badge/Security-report%20privately-b91c1c?style=flat-square" /></a>
</p>

# LifeSmart Platform

<p align="center">
  <img src="apps/accounts/brand/icon-192.png" width="96" height="96" alt="LifeSmart" />
</p>

<p align="center">
  <strong>One account. One design language. One home for the shared pieces behind every LifeSmart app.</strong>
</p>

<p align="center">
  <a href="docs/README.md"><img alt="Documentation" src="https://img.shields.io/badge/Docs-start%20here-14616e?style=for-the-badge" /></a>
  <a href=".nvmrc"><img alt="Node 22" src="https://img.shields.io/badge/Node-22-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white" /></a>
  <a href="tsconfig.base.json"><img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white" /></a>
  <a href="docs/publishing.md"><img alt="GitHub Packages" src="https://img.shields.io/badge/Registry-GitHub%20Packages-181717?style=for-the-badge&logo=github&logoColor=white" /></a>
</p>

<p align="center">
  <sub>Private suite infrastructure · reusable CI/CD · published packages · the LifeSmart Accounts service</sub>
</p>

---

## :sparkles: What is this repository?

`lifesmart-platform` is the shared foundation for the LifeSmart suite: the apps people sign
in to, the packages that make them feel like one product, and the workflows that ship them
safely. Apps keep their own repositories and release schedules. This repository holds the
pieces they all agree on.

```mermaid
flowchart TB
  subgraph Suite["LifeSmart suite"]
    direction LR
    apps["Apps<br/>Buzzer · Home · Net Worth · Financial Quiz<br/>SPZero · Life Balance · Calculator · Marketing"]
    accounts["Accounts<br/>accounts.lifesmartfinance.com"]
    analytics["Analytics<br/>analytics.lifesmartfinance.com"]
    status["Status<br/>status.lifesmartfinance.com"]
  end

  subgraph Platform["lifesmart-platform"]
    direction LR
    packages["Shared packages"]
    workflows["Reusable workflows"]
    templates["Project templates"]
    docs["Documentation"]
  end

  apps --> accounts
  apps --> packages
  accounts --> packages
  analytics --> accounts
  status --> accounts
  workflows -.-> apps
  templates -.-> apps
  docs -.-> apps
```

> [!TIP]
> Looking for how to connect an app, rotate a secret or find a service URL?
> Start at the [documentation hub](docs/README.md) and pick your path.

## :round_pushpin: At a glance

| Area                          | Where it lives                           | What it is                                                   |
| ----------------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| :package: Shared packages     | [`packages/*`](packages)                 | Framework-free libraries published to GitHub Packages        |
| :key: Accounts                | [`apps/accounts`](apps/accounts)         | `accounts.lifesmartfinance.com`, the single sign-on Worker   |
| :bar_chart: Analytics         | [`apps/analytics`](apps/analytics)       | Internal all-apps analytics dashboard                        |
| :traffic_light: Status        | [`apps/status`](apps/status)             | Public status checks for the Accounts service                |
| :recycle: CI and deploys      | [`.github/workflows`](.github/workflows) | Reusable Node CI and Cloudflare Worker deploy workflows      |
| :clipboard: Starter templates | [`templates/github`](templates/github)   | Baseline Dependabot config, PR template and caller workflows |
| :books: Documentation         | [`docs/`](docs/README.md)                | Developer, infrastructure, design and data-protection guides |

## :rocket: Quick start

```sh
# 1. Check Node and npm, install the workspaces and every app, create .dev.vars files
npm run setup

# 2. Start Accounts on http://localhost:8787
npm run dev --prefix apps/accounts
```

`npm run setup` is safe to run again. It creates `apps/accounts/.dev.vars` from the committed
template and never overwrites a file you already have. Fill in a Neon connection string for
`lifesmart-accounts-staging` or a dev branch, and add Google OAuth credentials if you need
Google sign-in.

> [!NOTE]
> Accounts is invite-only. Ask the team for an invitation or an approved email domain.
> `npm run local --prefix apps/accounts` starts the whole app with sample data on
> `http://localhost:8799` and needs no external accounts.

<details>
<summary><strong>:keyboard: Everyday commands</strong> (click to expand)</summary>

<br />

| Command                                | What it does                                                     |
| -------------------------------------- | ---------------------------------------------------------------- |
| `npm run setup`                        | Checks versions, installs everything and creates local env files |
| `npm run dev --prefix apps/accounts`   | Runs Accounts locally on `http://localhost:8787`                 |
| `npm run local --prefix apps/accounts` | Runs Accounts with sample data on `http://localhost:8799`        |
| `npm run dev:analytics`                | Starts the Analytics app locally                                 |
| `npm run check`                        | Typecheck, lint, format check, tests and build                   |
| `npm run ci:local`                     | Runs GitHub's checks on a clean copy of the last commit          |
| `npm run changeset`                    | Records a version bump for a changed published package           |
| `npm test`                             | Runs the root Vitest suite                                       |

Use <kbd>Ctrl</kbd> + <kbd>K</kbd> inside the Accounts UI to jump between pages.

</details>

## :package: Shared packages

Every package is typed, documented and published privately to GitHub Packages.

| Package                                                                             | Superpower                                                                      |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [`@lifesmart-financial-literacy/accounts-ui`](packages/accounts-ui/README.md)       | Web components for sign-in, account menu, organisation switcher and no-access   |
| [`@lifesmart-financial-literacy/analytics`](packages/analytics/README.md)           | Consent-aware, PII-free analytics with GA4 Consent Mode v2                      |
| [`@lifesmart-financial-literacy/auth-client`](packages/auth-client/README.md)       | Browser client for LifeSmart single sign-on and the Firebase token bridge       |
| [`@lifesmart-financial-literacy/auth-server`](packages/auth-server/README.md)       | Server SDK for sessions, tokens, permissions, tools, webhooks and API keys      |
| [`@lifesmart-financial-literacy/money-core`](packages/money-core/README.md)         | Pure TypeScript money maths for net worth, projections and Life Balance scoring |
| [`@lifesmart-financial-literacy/motion-react`](packages/motion-react/README.md)     | Shared React motion helpers built on Motion and LifeSmart tokens                |
| [`@lifesmart-financial-literacy/permissions`](packages/permissions/README.md)       | Permission catalogue, effective-permission evaluation and enforcement helpers   |
| [`@lifesmart-financial-literacy/profile-client`](packages/profile-client/README.md) | Tiny helpers to fetch a staff profile and render a name chip                    |
| [`@lifesmart-financial-literacy/tokens`](packages/tokens/README.md)                 | Design tokens, Tailwind presets, CSS variables and motion utilities             |

## :books: Documentation map

| I want to...                                     | Open this                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| :wave: Get started as a new developer            | [`docs/onboarding.md`](docs/onboarding.md)                         |
| :electric_plug: Connect an app to LifeSmart      | [`docs/developers/README.md`](docs/developers/README.md)           |
| :classical_building: Understand the hosted stack | [`docs/infrastructure/README.md`](docs/infrastructure/README.md)   |
| :art: Build UI that feels like LifeSmart         | [`docs/design/README.md`](docs/design/README.md)                   |
| :shield: Check access levels and permissions     | [`docs/ACCESS-LEVELS.md`](docs/ACCESS-LEVELS.md)                   |
| :lock: Report or fix a security issue            | [`SECURITY.md`](SECURITY.md)                                       |
| :handshake: Contribute a change                  | [`CONTRIBUTING.md`](CONTRIBUTING.md)                               |
| :scales: Answer a data-protection question       | [`docs/data-protection/README.md`](docs/data-protection/README.md) |
| :memo: Read an architecture decision record      | [`docs/adr/README.md`](docs/adr/README.md)                         |
| :bookmark_tabs: Browse every guide               | [`docs/README.md`](docs/README.md)                                 |

> [!IMPORTANT]
> Some docs are generated from code and tests. `docs/developers/openapi.json`,
> `docs/developers/mcp-openapi.json` and `docs/data-protection/retention.md` are checked by
> the Accounts test suite. Change the source and regenerate them instead of editing by hand.

## :hammer_and_wrench: What the platform gives you

- **TypeScript everywhere.** Strict, NodeNext modules, shared configs and typed contracts.
- **Real browser tests.** Accounts runs Playwright on desktop and phone sizes against a real
  in-process Postgres database.
- **Design tokens with motion built in.** Colour, type, radius, easing and duration come from
  one package, with reduced-motion behaviour included.
- **One front door for sign-in.** Accounts covers email and password, Google, passkeys,
  authenticator apps, backup codes, recovery, organisations, roles and tools.
- **Safe releases.** Reusable workflows, secret preflight checks, desktop deploy scripts and
  rollback notes live beside the code.
- **Docs that answer questions.** Every guide starts from what a person needs to do, in plain
  words, with UK spelling.

### Design and motion in one breath

> [!NOTE]
> The canonical standard is [`docs/design/README.md`](docs/design/README.md).
> Use LifeSmart tokens, respect `prefers-reduced-motion`, animate `transform` and `opacity`
> only, keep entrances at 16px or less, and make focus visible on every control.

```css
@import "@lifesmart-financial-literacy/tokens/tokens.css";
@import "@lifesmart-financial-literacy/tokens/motion.css";

.card {
  border-radius: var(--ls-radius-card);
  transition: transform var(--ls-duration-fast) var(--ls-ease-out-quick);
}
```

## :white_check_mark: Quality bar

- [x] `npm run check` runs typecheck, lint, formatting, tests and build.
- [x] `apps/accounts` has its own lockfile and test suite, including browser and visual tests.
- [x] `npm run lint` also enforces the LifeSmart rule: no em dash anywhere in the repository.
- [x] `npm run ci:local` reproduces GitHub's checks on a clean copy of the last commit.
- [ ] Your change? Run the checks and open a pull request with notes on what you tested.

<details>
<summary><strong>:books: Repo layout</strong> (click to expand)</summary>

<br />

```text
lifesmart-platform/
├── .github/workflows/       # Reusable CI and deploy workflows
├── apps/
│   ├── accounts/            # Single sign-on Worker (own lockfile)
│   ├── analytics/           # All-apps analytics dashboard (own lockfile)
│   └── status/              # Public status page (own lockfile)
├── docs/                    # Guides, ADRs, infrastructure, design and data protection
├── packages/                # Published shared packages
├── scripts/                 # Setup, shipping, backup and maintenance helpers
└── templates/github/        # Starter configs for other LifeSmart repos
```

</details>

## :handshake: Contributing and community

<p>
  <a href="CONTRIBUTING.md"><img alt="Contributing" src="https://img.shields.io/badge/Contributing-guide-14616e?style=flat-square" /></a>
  <a href="CODE_OF_CONDUCT.md"><img alt="Code of conduct" src="https://img.shields.io/badge/Code%20of%20conduct-read-14616e?style=flat-square" /></a>
  <a href="SECURITY.md"><img alt="Security policy" src="https://img.shields.io/badge/Security-private%20report-b91c1c?style=flat-square" /></a>
  <a href="CHANGELOG.md"><img alt="Changelog" src="https://img.shields.io/badge/Changelog-packages-6b7280?style=flat-square" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-proprietary-6b7280?style=flat-square" /></a>
</p>

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- Report vulnerabilities privately through [SECURITY.md](SECURITY.md), never in a public issue.
- Be kind. The [Code of Conduct](CODE_OF_CONDUCT.md) applies to every space in this repo.
- Published packages use [Changesets](docs/publishing.md). Add one when a package changes.

This repository is private and proprietary.[^1] See [LICENSE](LICENSE) for the full terms.

---

<p align="center">
  <sub>Built with care for LifeSmart · <a href="docs/README.md">Documentation</a> · <a href="docs/infrastructure/README.md">Infrastructure</a> · <a href="docs/design/README.md">Design and motion</a></sub>
</p>

[^1]: Copyright LifeSmart. All rights reserved. Unauthorised copying, modification or distribution is prohibited without prior written permission.

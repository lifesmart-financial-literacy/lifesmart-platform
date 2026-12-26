# :books: LifeSmart Platform documentation

<p align="center">
  <a href="../README.md"><img alt="Back to README" src="https://img.shields.io/badge/Back-README-14616e?style=flat-square" /></a>
  <a href="developers/README.md"><img alt="Developer guide" src="https://img.shields.io/badge/Developers-connect%20an%20app-0f766e?style=flat-square" /></a>
  <a href="infrastructure/README.md"><img alt="Infrastructure" src="https://img.shields.io/badge/Infrastructure-suite%20guide-b45309?style=flat-square" /></a>
  <a href="design/README.md"><img alt="Design" src="https://img.shields.io/badge/Design-tokens%20and%20motion-7c3aed?style=flat-square" /></a>
  <a href="data-protection/README.md"><img alt="Data protection" src="https://img.shields.io/badge/Data-protection-1d4ed8?style=flat-square" /></a>
</p>

<p align="center">
  <strong>The map for everything shared across the LifeSmart suite.</strong><br />
  <sub>Written for people in a hurry: start with the job you need to do, then open the guide.</sub>
</p>

---

## :round_pushpin: Pick your path

| I am...                                | Start here                                                                          | You will find                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| :wave: New to the team                 | [`onboarding.md`](onboarding.md)                                                    | `npm run setup`, local URLs, test credentials and every app repository        |
| :electric_plug: Connecting an app      | [`developers/README.md`](developers/README.md)                                      | Shared cookie, OIDC, Firebase bridge, UI components, permissions and webhooks |
| :classical_building: Running the suite | [`infrastructure/README.md`](infrastructure/README.md)                              | Hosting, Neon, Cloudflare, Firebase, Resend, Stripe, CI/CD and runbooks       |
| :art: Building a LifeSmart screen      | [`design/README.md`](design/README.md)                                              | Tokens, motion standard, component stacks, accessibility and page patterns    |
| :shield: Working with access           | [`ACCESS-LEVELS.md`](ACCESS-LEVELS.md)                                              | Owners, admins, staff levels, overrides, CLI and OIDC claims                  |
| :scales: Answering a data question     | [`data-protection/README.md`](data-protection/README.md)                            | Schools guide, retention schedule, requests, DPIAs and incidents              |
| :key: Managing keys and sign-in        | [`API-KEYS.md`](API-KEYS.md) · [`add-sso-to-an-app.md`](add-sso-to-an-app.md)       | Key formats, introspection, OIDC setup and the Firebase bridge                |
| :recycle: Changing CI or publishing    | [`reusable-workflows.md`](reusable-workflows.md) · [`publishing.md`](publishing.md) | Workflow inputs, Dependabot policy and Changesets                             |
| :memo: Asking "why is it like this?"   | [`adr/README.md`](adr/README.md)                                                    | Architecture decision records with status and context                         |

```mermaid
flowchart TD
  home["docs/ · documentation hub"] --> start["New here?<br/>onboarding.md"]
  home --> dev["Connecting an app?<br/>developers/"]
  home --> infra["Running the suite?<br/>infrastructure/"]
  home --> design["Building UI?<br/>design/"]
  home --> privacy["Data questions?<br/>data-protection/"]
  home --> decisions["Why it works this way?<br/>adr/"]
  home --> reference["Reference<br/>access levels · API keys · SSO · i18n · workflows · publishing"]
```

## :compass: Start with the job

### :electric_plug: Connect a LifeSmart app

1. Read the [developer guide](developers/README.md).
2. Choose the way in: shared cookie, OpenID Connect or the Firebase bridge.
3. Add [ready-made buttons and menus](../packages/accounts-ui/README.md) if you want them.
4. Check permissions with `can` and `hasTool`, and subscribe to [webhooks](developers/README.md#webhooks).
5. When something is stuck, use the [troubleshooting table](developers/README.md#when-something-goes-wrong).

> [!TIP]
> Apps on `*.lifesmartfinance.com` get the shared session cookie. Apps on any other domain
> should use OpenID Connect. Apps whose browser code reads Firestore need the Firebase token.

### :classical_building: Run and change the infrastructure

| Guide                                                                                | What it answers                                                     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| [Suite map](infrastructure/suite-map.md)                                             | Which app lives where, in which repo, on which stack and data store |
| [Hosting](infrastructure/hosting.md)                                                 | Cloudflare Workers and Pages, zones and Bot Fight Mode              |
| [Data](infrastructure/data.md)                                                       | Neon projects, branches and Firebase projects                       |
| [Auth and SSO](infrastructure/auth-and-sso.md)                                       | Accounts, OIDC, the Firebase bridge and feature flags               |
| [Email](infrastructure/email.md)                                                     | Resend senders and email secrets                                    |
| [Stripe](infrastructure/stripe.md)                                                   | Payments behind feature flags                                       |
| [CI/CD](infrastructure/ci-cd.md)                                                     | GitHub Actions, desktop deploys, Dependabot and rollbacks           |
| [Secrets](infrastructure/secrets.md) · [Rotation](infrastructure/secret-rotation.md) | Where each secret lives and how to replace it safely                |
| [Environments and runbooks](infrastructure/environments-and-runbooks.md)             | Staging vs production, flags, local runs and incident steps         |
| [Releases](infrastructure/releases.md) · [Backups](infrastructure/backups.md)        | How Accounts ships, is tested, is restored and is rolled back       |
| [Legacy](infrastructure/legacy.md)                                                   | Old paths and when they go                                          |
| [Glossary](infrastructure/glossary.md)                                               | Shared words used across the suite                                  |

### :art: Build UI and motion

- Start with [design and motion](design/README.md).
- Pick [tokens](../packages/tokens/README.md), [Motion helpers](../packages/motion-react/README.md)
  and the right component stack for your framework.
- Check [pupil visibility](design/pupil-visibility.md) before showing anything to a class.
- Open the Accounts design catalogue at `/admin/design` when running locally.

### :scales: Handle data carefully

- [Data protection overview](data-protection/README.md)
- [For schools](data-protection/schools.md)
- [Retention schedule](data-protection/retention.md)
- [Requests from people](data-protection/requests.md)
- [Impact assessment](data-protection/impact-assessment.md)
- [If data is lost or leaked](data-protection/incidents.md)

## :compass: Reading order for new developers

- [ ] Run `npm run setup` from the repository root.
- [ ] Run Accounts locally and sign in with a sample person or an invite.
- [ ] Skim the [design standard](design/README.md).
- [ ] Read [what you know about a person](developers/README.md#what-you-know-about-a-person).
- [ ] Check [access levels](ACCESS-LEVELS.md) so you know who can do what.
- [ ] Find the app you are working on in the [suite map](infrastructure/suite-map.md).

## :memo: Conventions in these docs

> [!IMPORTANT]
>
> - Write for a person who is in a hurry and may be on a phone.
> - Use UK spelling, short sentences and plain words.
> - Never use the em dash character. Use a hyphen, a comma, a colon or two sentences.
> - Prefer links to the source of truth over copied facts that can drift.

> [!WARNING]
> Generated files are checked by tests. Do not edit `developers/openapi.json`,
> `developers/mcp-openapi.json` or `data-protection/retention.md` by hand. Change the code or
> source data and regenerate them with the command described in each guide.

<details>
<summary><strong>:jigsaw: Which docs belong to which audience?</strong> (click to expand)</summary>

<br />

| Audience                  | Best entry point                                                                |
| ------------------------- | ------------------------------------------------------------------------------- |
| App developers            | [developers/README.md](developers/README.md)                                    |
| LifeSmart staff           | [infrastructure/README.md](infrastructure/README.md)                            |
| Frontend and design       | [design/README.md](design/README.md)                                            |
| Security and access       | [ACCESS-LEVELS.md](ACCESS-LEVELS.md) · [API-KEYS.md](API-KEYS.md)               |
| Data protection leads     | [data-protection/README.md](data-protection/README.md)                          |
| Maintainers and reviewers | [adr/README.md](adr/README.md) · [reusable-workflows.md](reusable-workflows.md) |

</details>

## :link: Useful links

<p>
  <a href="../README.md"><img alt="Platform README" src="https://img.shields.io/badge/Repository-README-14616e?style=flat-square" /></a>
  <a href="../CONTRIBUTING.md"><img alt="Contributing" src="https://img.shields.io/badge/Contributing-guide-0f766e?style=flat-square" /></a>
  <a href="../SECURITY.md"><img alt="Security" src="https://img.shields.io/badge/Security-report%20privately-b91c1c?style=flat-square" /></a>
  <a href="../CODE_OF_CONDUCT.md"><img alt="Code of conduct" src="https://img.shields.io/badge/Community-code%20of%20conduct-7c3aed?style=flat-square" /></a>
</p>

- [LifeSmart Accounts](https://accounts.lifesmartfinance.com)
- [LifeSmart home](https://home.lifesmartfinance.com)
- [LifeSmart public site](https://lifesmartfinance.com)
- [This repository's place in the suite](LIFESMART-INFRASTRUCTURE.md)

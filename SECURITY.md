# :shield: Security policy

<p>
  <a href="README.md"><img alt="LifeSmart Platform" src="https://img.shields.io/badge/LifeSmart-Platform-14616e?style=flat-square" /></a>
  <a href="https://github.com/lifesmart-financial-literacy/lifesmart-platform/security/advisories/new"><img alt="Private report" src="https://img.shields.io/badge/Report-privately-b91c1c?style=flat-square" /></a>
  <a href="CONTRIBUTING.md"><img alt="Contributing" src="https://img.shields.io/badge/Contributing-guide-0f766e?style=flat-square" /></a>
</p>

> [!CAUTION]
> Do not open a public GitHub issue for a security finding. Report it privately and give us
> a chance to fix it first.

## :round_pushpin: On this page

- [Supported versions](#supported-versions)
- [Reporting a vulnerability](#reporting-a-vulnerability)
- [What to include](#what-to-include)
- [What happens next](#what-happens-next)
- [Secrets](#secrets)

---

<a id="supported-versions"></a>

## :package: Supported versions

Security fixes land on `main`. Accounts and analytics deploys follow the workflows in this
repository.

| Surface                 | Where fixes land   | Notes                                                         |
| ----------------------- | ------------------ | ------------------------------------------------------------- |
| `lifesmart-platform`    | `main`             | Shared packages, Accounts, Analytics, Status and workflows    |
| Published packages      | `main` + release   | Packages under `packages/*` publish to GitHub Packages        |
| Legacy app repositories | Own default branch | Each LifeSmart app keeps its own repository and release cycle |

<a id="reporting-a-vulnerability"></a>

## :mailbox_with_no_mail: Reporting a vulnerability

Report it privately through one of these routes:

1. **[Open a private advisory](https://github.com/lifesmart-financial-literacy/lifesmart-platform/security/advisories/new)**
2. Or contact LifeSmart engineering through your usual LifeSmart channel.

<a id="what-to-include"></a>

<details>
<summary><strong>:mag: What to include</strong> (click to expand)</summary>

<br />

- What is wrong, and where it lives.
- What someone could do with it.
- How to reproduce it, with the smallest steps you can manage.
- Whether it affects local development, staging or production.
- Whether Accounts sign-in, Neon, OAuth or another service is involved.

</details>

> [!TIP]
> Screenshots, request IDs and approximate times help. Do not send live passwords, tokens or
> personal data.

<a id="what-happens-next"></a>

## :hourglass_flowing_sand: What happens next

- We acknowledge your report within a few working days.
- We investigate, ask follow-up questions if needed and keep you updated.
- We fix the issue, add tests where possible and tell you when a fix is live.
- We credit you if you would like, once the issue is resolved.

<a id="secrets"></a>

## :lock: Secrets

Never commit `.dev.vars`, OAuth client secrets, Neon connection strings or API tokens.
Published packages under `packages/*` must not embed credentials.

If a credential leaks:

1. Rotate it immediately in the provider dashboard.
2. Tell the team through the private channel above.
3. Check usage and audit logs for anything unexpected.
4. Follow the relevant guide in [docs/infrastructure/secret-rotation.md](docs/infrastructure/secret-rotation.md).

---

<p>
  <a href="README.md"><img alt="Back to README" src="https://img.shields.io/badge/Back-README-14616e?style=flat-square" /></a>
  <a href="docs/README.md"><img alt="Documentation" src="https://img.shields.io/badge/Docs-start%20here-0f766e?style=flat-square" /></a>
  <a href="https://github.com/lifesmart-financial-literacy/lifesmart-platform/security/advisories/new"><img alt="Report privately" src="https://img.shields.io/badge/Report-privately-b91c1c?style=flat-square" /></a>
</p>

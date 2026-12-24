# Shared packages and tokens

Published from **lifesmart-platform** to **GitHub Packages**
(`https://npm.pkg.github.com`). The npm scope must match the org, so package
names are `@lifesmart-financial-literacy/<name>`. Apps that prefer the short
`@lifesmart/<name>` import path can alias it; see
[docs/publishing.md](../publishing.md).

| Package                                        | What it is                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `@lifesmart-financial-literacy/analytics`      | Consent-gated GA4 / Cloudflare analytics                                                                            |
| `@lifesmart-financial-literacy/auth-client`    | Client helpers for talking to the accounts service                                                                  |
| `@lifesmart-financial-literacy/auth-server`    | Server SDK for accounts: sessions, tokens, permissions, tools, sign-out, webhooks, API keys                         |
| `@lifesmart-financial-literacy/accounts-ui`    | Web components: sign-in button, account menu, organisation switcher, no-access page                                 |
| `@lifesmart-financial-literacy/money-core`     | Shared money / Life Balance maths                                                                                   |
| `@lifesmart-financial-literacy/tokens`         | Design tokens (including a Tailwind v3 preset, springs, and `motion.css` utilities; `ls-` prefixed families)        |
| `@lifesmart-financial-literacy/motion-react`   | React helpers on top of Motion and the tokens (Reveal, PageTransition, Skeleton, reduced-motion hook)               |
| `@lifesmart-financial-literacy/profile-client` | Dependency-free fetch + avatar chip for the global accounts staff profile (`lifesmart_profile` / `/api/profile/me`) |

Apps often vendor analytics (and sometimes tokens) so production builds do
not need a registry token.

## Install in another repo

`.npmrc`:

```ini
@lifesmart-financial-literacy:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

In GitHub Actions, the reusable `ci-node.yml` workflow with
`github-packages: true` sets this up using `GITHUB_TOKEN`. Each package's
settings must grant the consuming repo **read** access (Package settings →
Manage Actions access).

Locally, `NODE_AUTH_TOKEN` is a GitHub token that can read packages (a
classic token with `read:packages`, or a fine-grained token with package
read). Never commit the token.

## Releasing packages

1. Merge PRs that include changesets.
2. Run `npm run version-packages` on a branch, open a PR, merge it.
3. `.github/workflows/release.yml` publishes any package whose version is
   not yet on GitHub Packages, using the workflow `GITHUB_TOKEN`
   (`packages: write`).

**Current caveat:** GitHub Actions for the org is blocked by a billing /
spending-limit error, so package publishes may need to wait or be run
another way until billing is fixed. See [CI/CD](./ci-cd.md).

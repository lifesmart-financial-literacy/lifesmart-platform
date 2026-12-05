# New developer onboarding

Every LifeSmart app has the same first command. Clone the repo you need, then:

```sh
npm run setup
npm run dev
```

`npm run setup` is a cross-platform Node script (`scripts/setup.mjs`). It checks your Node and npm versions, installs dependencies (including workspaces), and creates local env files from the committed templates without overwriting files you already have. Re-running it is safe.

Fill in the placeholders after setup. Get values from the Neon console, the Cloudflare dashboard, the Firebase console, the Stripe sandbox, or the team password manager. Never commit real secrets or paste them into chat.

Ask the team for any test logins you need (they live in the team password manager). Accounts is invite-only, so you will need an invite, an approved email domain, or an existing Home-linked user to sign in there.

## Repositories

| App                        | GitHub repo                                                                                  | After `npm run setup`                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buzzer (LifeSmart.live)    | [Buzzer](https://github.com/lifesmart-financial-literacy/Buzzer)                             | `npm run dev` - http://localhost:5173. Needs a Neon dev-branch URL, then `npm run db:prepare`. Ask for a teacher test login.                                                                              |
| Financial Quiz             | [Financial-Quiz](https://github.com/lifesmart-financial-literacy/Financial-Quiz)             | `npm run dev` - http://localhost:5173. Fill Firebase values in `.env`. Ask for the staging QA login.                                                                                                      |
| Net Worth                  | [networth-tool](https://github.com/lifesmart-financial-literacy/networth-tool)               | `npm run dev` - http://localhost:5173. Fill Neon / Auth / Stripe sandbox values. Ask for a test user.                                                                                                     |
| SPZero                     | [spzero](https://github.com/lifesmart-financial-literacy/spzero)                             | `npm run dev` from the repo root (it runs the app in `website/`). Fill Neon / Auth values. Ask for a test login.                                                                                          |
| Marketing site             | [Marketing-Site](https://github.com/lifesmart-financial-literacy/Marketing-Site)             | `npm run dev` - http://localhost:3000. Resend and Turnstile are optional for local work. No login.                                                                                                        |
| Home                       | [LifeSmart-Home](https://github.com/lifesmart-financial-literacy/LifeSmart-Home)             | `npm run dev` - http://localhost:5173. Fill Firebase values in `.env`. Ask for a Home test login.                                                                                                         |
| Life Balance               | [Lifebalance](https://github.com/lifesmart-financial-literacy/Lifebalance)                   | `npm run dev` - http://localhost:3000. No login. Analytics IDs are optional.                                                                                                                              |
| Calculator                 | [lifesmart-calculator](https://github.com/lifesmart-financial-literacy/lifesmart-calculator) | `npm run dev` - http://localhost:5173. No login. Analytics IDs are optional.                                                                                                                              |
| Accounts + shared packages | [lifesmart-platform](https://github.com/lifesmart-financial-literacy/lifesmart-platform)     | Root setup installs the packages _and_ `apps/accounts`. Then `npm run dev --prefix apps/accounts` - http://localhost:8787. Needs a Neon URL and, for Google sign-in, the OAuth client. Ask for an invite. |
| Budget Tool                | [budget-tool](https://github.com/lifesmart-financial-literacy/budget-tool)                   | `npm run dev` - http://localhost:5173. No login. Answers stay in the browser.                                                                                                                             |
| Balinca                    | [balinca](https://github.com/lifesmart-financial-literacy/balinca)                           | `npm run dev` - http://localhost:3000. Fill Firebase values in `.env`. Ask for a Balinca test login.                                                                                                      |

Node 22 is the suite default (see each repo's `.nvmrc` or `engines` in `package.json`). Financial Quiz still declares a slightly older range; the setup script will tell you if your versions are too old.

This platform repo also holds shared packages, reusable workflows, and the [suite infrastructure guide](./infrastructure/README.md).

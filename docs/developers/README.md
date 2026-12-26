# Connect an app to LifeSmart accounts

<p>
  <a href="../../README.md"><img alt="LifeSmart Platform" src="https://img.shields.io/badge/LifeSmart-Platform-14616e?style=flat-square" /></a>
  <a href="../README.md"><img alt="Docs hub" src="https://img.shields.io/badge/Docs-all%20guides-0f766e?style=flat-square" /></a>
  <a href="mcp.md"><img alt="MCP" src="https://img.shields.io/badge/MCP-developer%20server-7c3aed?style=flat-square" /></a>
  <a href="openapi.json"><img alt="OpenAPI" src="https://img.shields.io/badge/API-OpenAPI%203.1-1d4ed8?style=flat-square" /></a>
  <a href="../data-protection/README.md"><img alt="Data protection" src="https://img.shields.io/badge/Data-protection-guide-b45309?style=flat-square" /></a>
</p>

Start here. LifeSmart accounts signs people in once for every LifeSmart app, and tells your app who they are, which organisation they belong to and what they can open.

```mermaid
flowchart LR
  app(["Your app"]) --> where{"Where does it run?"}
  where -->|"*.lifesmartfinance.com"| cookie["Shared cookie<br/>accounts-ui + auth-client"]
  where -->|"Own domain or own sessions"| oidc["OpenID Connect<br/>auth-server or any OIDC library"]
  where -->|"Browser reads Firestore"| firebase["Firebase bridge<br/>custom token"]
  cookie --> check["Check on your server<br/>before giving anyone data"]
  oidc --> check
  firebase --> check
```

> [!TIP]
> Build against staging at `https://staging-accounts.lifesmartfinance.com`, or run the whole
> Accounts app locally with sample data: `npm run local --prefix apps/accounts`.

- [Which way to connect](#which-way-to-connect)
- [Quick starts](#quick-starts): [browser](#browser), [Hono on Workers](#hono-on-workers), [Express](#express), [Better Auth](#better-auth-oidc), [Firebase](#firebase), [anything else](#anything-else-oidc)
- [Ready-made buttons and menus](#ready-made-buttons-and-menus)
- [What you know about a person](#what-you-know-about-a-person)
- [Permissions and tools](#permissions-and-tools)
- [Signing out](#signing-out)
- [Webhooks](#webhooks)
- [Check an API key](#check-an-api-key)
- [API reference](#api-reference)
- [When something goes wrong](#when-something-goes-wrong)

There is also a [developer MCP server](mcp.md) for running the site from your own programs. One person can use it.

## Which way to connect

| Your app                                        | Use                | Why                                              |
| ----------------------------------------------- | ------------------ | ------------------------------------------------ |
| Is on `*.lifesmartfinance.com`                  | The shared cookie  | People are already signed in. Nothing to set up. |
| Is on another domain, or keeps its own sessions | OpenID Connect     | The cookie does not reach it.                    |
| Reads Firestore from the browser                | The Firebase token | Firestore rules need a Firebase sign-in.         |

Build against staging: `https://staging-accounts.lifesmartfinance.com`. Staging has its own accounts. To run accounts on your own machine with sample people and nothing to set up, use `npm run local --prefix apps/accounts` in this repo.

The packages are on GitHub Packages: see [how to install them](../infrastructure/shared-packages.md#install-in-another-repo).

## Quick starts

### Browser

```ts
import { createAccountsClient } from "@lifesmart-financial-literacy/auth-client";

const accounts = createAccountsClient({ accountsUrl: "production" });
const session = await accounts.getSession(); // null when signed out
if (!session) location.assign(accounts.signInUrl(location.href));
```

This is for showing the right screen. Check again on your server before you give anyone data.

### Hono on Workers

```ts
import { createAccountsServer } from "@lifesmart-financial-literacy/auth-server";
import { requireAccount } from "@lifesmart-financial-literacy/auth-server/hono";

// Outside the handler, so signing keys are cached between requests.
const accounts = createAccountsServer({ accounts: "production" });

app.use("/app/*", requireAccount(accounts, { tool: "networth" }));
app.get("/app/me", (c) => c.json({ name: c.get("account").name }));
```

Pages are sent to sign in. API calls get a 401 or a 403 with a message you can show.

### Express

```ts
import { requireAccount } from "@lifesmart-financial-literacy/auth-server/express";

app.use("/api", requireAccount(accounts, { permission: "reports.view" }));
app.get("/api/me", (req, res) => res.json({ name: req.account.name }));
```

Use this only where accounts can see the visitor's own address, which means behind Cloudflare on `lifesmartfinance.com`. Organisations can limit sign-in to their own network, and from any other server accounts would see your server's address and end the session. Use OpenID Connect there.

### Better Auth (OIDC)

Register the app and wire it in with [the step by step](../add-sso-to-an-app.md). It covers settings, linking to existing accounts and a checklist.

### Firebase

```ts
const { token } = await accounts.getFirebaseToken("your-project-id");
await signInWithCustomToken(getAuth(), token);
```

The project has to be added to accounts first: [section 5 of the step by step](../add-sso-to-an-app.md#5-firebase-apps-custom-token-bridge).

### Anything else (OIDC)

Any OpenID Connect library works. Register the app as above, then point the library at `https://accounts.lifesmartfinance.com/api/auth/.well-known/openid-configuration`. Use the authorization code flow with PKCE and `client_secret_basic`. Then check the ID token:

```ts
const accounts = createAccountsServer({ accounts: "production", clientId: "myapp" });
const account = await accounts.verifyIdToken(idToken, { nonce });
```

Ask for these scopes:

| Scope            | Gives you                                                                               |
| ---------------- | --------------------------------------------------------------------------------------- |
| `openid`         | `sub`, the account id. Always ask for it.                                               |
| `email`          | `email`, `email_verified`                                                               |
| `profile`        | `name`, `picture`, permissions, organisation, tools and the staff profile               |
| `permissions`    | Permissions, organisation and tools, without the name. Not needed as well as `profile`. |
| `offline_access` | A refresh token                                                                         |

## Ready-made buttons and menus

```html
<script type="module">
  import "@lifesmart-financial-literacy/accounts-ui";
</script>

<lifesmart-account></lifesmart-account>
```

That is a sign-in button that turns into the person's menu, with an organisation switcher for people who have several. There is also `<lifesmart-sign-in>` and `<lifesmart-no-access>`. They work in any framework and take your app's LifeSmart tokens. See [the package](../../packages/accounts-ui/README.md).

## What you know about a person

The SDK gives you the same `Account` whichever way someone signed in. The raw names are for apps that do not use it.

| `Account`       | Session answer       | Token            | What it is                                                                                    |
| --------------- | -------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `id`            | `user.id`            | `sub`            | Never changes. Store this, not the email address, which can change.                           |
| `email`         | `user.email`         | `email`          | In lower case                                                                                 |
| `emailVerified` | `user.emailVerified` | `email_verified` | Do not link an existing account by email address unless this is true                          |
| `name`          | `user.name`          | `name`           |                                                                                               |
| `principal`     | `principal`          | `principal`      | `employee` works at LifeSmart. `external` belongs to an organisation.                         |
| `permissions`   | `permissions`        | `permissions`    | What someone may do. `*` is everything. See [access levels](../ACCESS-LEVELS.md).             |
| `organisation`  | `org`                | `org`            | The one they are using now: `id`, `slug`, `name`, `kind`, `role` (`owner`, `admin`, `member`) |
| `tools`         | `entitlements`       | `entitlements`   | Ids of the tools they can open for that organisation                                          |
| `sessionId`     |                      | `sid`            | Matches the sign-out message for this session                                                 |

`organisation.support` is true when a LifeSmart person is looking at an organisation to help it. They get that organisation's tools and nothing more.

Job title, timezone and theme are in the [staff profile](../GLOBAL-PROFILE.md).

## Permissions and tools

There are two questions, and most apps need both.

- **Does their organisation have this tool?** `hasTool(account, "networth")`. LifeSmart staff can open every tool.
- **May this person do this?** `can(account, "reports.view")`.

```ts
import { can, hasTool, refusal } from "@lifesmart-financial-literacy/auth-server";

const no = refusal(account, { tool: "networth", permission: "reports.view" });
if (no) return Response.json({ error: no.code, message: no.message }, { status: no.status });
```

Permission keys and tool ids are listed in [`packages/permissions`](../../packages/permissions). Add new ones there.

A token is a snapshot. With the shared cookie every request is checked fresh. With OpenID Connect, use [webhooks](#webhooks) or refresh the token to notice a change before the next sign-in.

## Signing out

**Sending people to sign out.** Link to `accounts.signOutUrl(returnTo)`. OpenID Connect apps that end only their own session leave the person signed in to accounts, so the next click on "Continue with LifeSmart" signs them straight back in. To end both, end your session and redirect to `accounts.oidcSignOutUrl(idToken, returnTo)`. `returnTo` must be registered for your app.

**Being told someone signed out.** When someone signs out, is signed out by staff or is disabled, accounts sends a message to every OpenID Connect app they used. Give your app's sign-out message address at `/admin/clients`, then:

```ts
app.post("/auth/backchannel-logout", async (c) => {
  const { sessionId, accountId } = await accounts.verifyLogout(c.req.raw);
  // Save the ID token's sid with your session at sign-in, so you can find it here.
  await (sessionId ? endSession(sessionId) : endAllSessions(accountId));
  return c.body(null, 200);
});
```

Apps on the shared cookie need none of this: the next request finds no session. Firebase sign-ins are the exception. They last up to an hour after signing out, so call `signOut(getAuth())` as well.

## Webhooks

Accounts can tell your server when something changes. Add one at `/admin/webhooks`, choose the events and keep the secret it shows you once.

```ts
import { verifyWebhook } from "@lifesmart-financial-literacy/auth-server";

app.post("/webhooks/accounts", async (c) => {
  const event = await verifyWebhook(c.req.raw, c.env.ACCOUNTS_WEBHOOK_SECRET);
  if (await alreadyHandled(event.id)) return c.body(null, 200);
  if (event.type === "user.disabled") await lockOut(event.data.userId);
  return c.body(null, 200);
});
```

- Messages carry ids, never names or email addresses. Look up anything else you need.
- Answer within 8 seconds. Any 2xx means you have it. Redirects are not followed.
- Anything else is tried again, 7 times over about a day and a half, with the same `event.id`. Then owners are emailed. You can see every delivery and send one again in admin.
- Messages can arrive twice or out of order.
- They follow [Standard Webhooks](https://www.standardwebhooks.com), so its libraries work in other languages.

| Event                              | `data`                               |
| ---------------------------------- | ------------------------------------ |
| `user.created`, `user.deleted`     | `userId`                             |
| `user.disabled`, `user.enabled`    | `userId`                             |
| `user.email_changed`               | `userId`                             |
| `user.roles_changed`               | `userId`                             |
| `session.ended`                    | `userId`, `sessionId`                |
| `organisation.member_added`        | `organisationId`, `userId`, `role`   |
| `organisation.member_role_changed` | `organisationId`, `userId`, `role`   |
| `organisation.member_removed`      | `organisationId`, `userId`           |
| `organisation.tool_changed`        | `organisationId`, `toolId`, `status` |
| `organisation.tool_removed`        | `organisationId`, `toolId`           |
| `organisation.status_changed`      | `organisationId`, `status`           |

## Check an API key

If your app takes LifeSmart API keys (`lsk_...`), let accounts check them. Limits, expiry and the record of use then work without any code of yours.

```ts
const check = await accounts.checkApiKey(key, {
  secret: env.KEYS_INTROSPECT_SECRET,
  app: "myapp",
  ip: request.headers.get("cf-connecting-ip"),
  endpoint: "GET /summary",
});
if (!check.active) return new Response(null, { status: check.reason === "rate" ? 429 : 401 });
```

Always send `ip`. A key limited to a network is refused without it. Making keys: [API keys](../API-KEYS.md).

## API reference

Staff can browse it, and try the safe parts as themselves, at [accounts.lifesmartfinance.com/admin/api](https://accounts.lifesmartfinance.com/admin/api). The same thing for programs is [openapi.json](openapi.json).

The SDK is typed from it:

```ts
const { data, error } = await accounts.api.GET("/api/me/flags", { headers: { cookie } });
```

**Changing the API.** Answers are described once, in [`apps/accounts/src/contracts.ts`](../../apps/accounts/src/contracts.ts). Every accounts test checks real answers against it, so drift fails. After changing it:

```sh
npx --prefix apps/accounts vitest run --root apps/accounts test/openapi.test.ts -u
npm run generate -w packages/auth-server
```

Add fields freely. Do not remove or retype one that apps use.

## When something goes wrong

| What you see                                               | Usually                                                                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getSession()` is always null, but accounts says signed in | The page is not on `*.lifesmartfinance.com`. `localhost` and `*.pages.dev` never get the cookie.                                                      |
| It is null on staging only                                 | The app is asking production. Staging has its own cookie and its own accounts.                                                                        |
| CORS error                                                 | The page's address is not trusted. It has to be HTTPS on `lifesmartfinance.com`, or in `EXTRA_TRUSTED_ORIGINS`.                                       |
| `invalid_redirect_uri`                                     | The address must match a registered one exactly, including the path and any slash at the end.                                                         |
| `BAD_TOKEN`                                                | The wrong `clientId`, the wrong environment, or a server clock more than 30 seconds out.                                                              |
| "Account not linked"                                       | Your app already has that email address, unconfirmed on one side. Confirm it, then try again.                                                         |
| Signed in, but `permissions` is empty                      | Two-step sign-in is required and not set up, or nobody has given them an access level. For a token, `profile` or `permissions` was not in the scopes. |
| Someone lost a tool                                        | Their organisation's access ended, or they switched organisation. See their page in admin.                                                            |
| `BAD_SIGNATURE` on a webhook                               | Something read or changed the body first. Give `verifyWebhook` the untouched request.                                                                 |
| People are signed out straight away                        | Their organisation limits sign-in to its own network and accounts is seeing your server's address. See [Express](#express).                           |

Still stuck: find the request id in the `x-request-id` header and look it up in the logs, as described in [environments and runbooks](../infrastructure/environments-and-runbooks.md).

Background: [why it works this way](../adr/0001-single-sign-on.md), [organisations](../adr/0002-organisations.md), [the service itself](../infrastructure/auth-and-sso.md).

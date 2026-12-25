# @lifesmart-financial-literacy/auth-server

Server side of LifeSmart single sign-on, for Workers and Node 20 or newer: who is signed in, what they may do, sign-out messages, webhooks and API keys.

```ts
import { createAccountsServer } from "@lifesmart-financial-literacy/auth-server";
import { requireAccount } from "@lifesmart-financial-literacy/auth-server/hono"; // or /express

const accounts = createAccountsServer({ accounts: "production", clientId: "myapp" });

app.use("/app/*", requireAccount(accounts, { tool: "networth", permission: "reports.view" }));
```

| You have                           | Use                                                        |
| ---------------------------------- | ---------------------------------------------------------- |
| A request with the shared cookie   | `accounts.getAccount(request)`                             |
| An ID token                        | `accounts.verifyIdToken(token, { nonce })`                 |
| A back-channel sign-out request    | `accounts.verifyLogout(request)`                           |
| A webhook                          | `verifyWebhook(request, secret)`                           |
| An API key someone sent you        | `accounts.checkApiKey(key, { secret, app, ip, endpoint })` |
| An `Account` and a question        | `can`, `hasTool`, `refusal`                                |
| Anything else in the API reference | `accounts.api.GET("/api/me/flags", ...)`                   |

Everything is explained, with examples, in the [developer guide](../../docs/developers/README.md).

`src/api.ts` is generated from `docs/developers/openapi.json` by `npm run generate`. The accounts tests in `apps/accounts/test/developer.pg.test.ts` run this package against the real service.

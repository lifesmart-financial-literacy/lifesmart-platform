# @lifesmart-financial-literacy/auth-client

Browser client for LifeSmart single sign-on at `accounts.lifesmartfinance.com`
(see [`docs/adr/0001-single-sign-on.md`](../../docs/adr/0001-single-sign-on.md)).
Framework-free, no dependencies.

```ts
import { createAccountsClient } from "@lifesmart-financial-literacy/auth-client";

const accounts = createAccountsClient({ accountsUrl: "staging" }); // or "production" / a URL

const session = await accounts.getSession(); // null when signed out
if (!session) window.location.assign(accounts.signInUrl(window.location.href));

// Apps that still use Firestore (Home, Financial Quiz): sign into Firebase as the same person.
const { token } = await accounts.getFirebaseToken("lifesmart-home");
await signInWithCustomToken(getAuth(), token);

// Sign out everywhere
window.location.assign(accounts.signOutUrl("https://home.lifesmartfinance.com/"));
```

Only pages on `*.lifesmartfinance.com` can use it: the session cookie is `SameSite=Lax`
on that domain, so other sites (and `*.pages.dev` previews) are cross-site and get no session.
`lifesmart.live` will use OIDC instead (ADR phase 3b).

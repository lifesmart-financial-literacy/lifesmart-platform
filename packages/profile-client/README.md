# @lifesmart-financial-literacy/profile-client

Tiny, dependency-free helpers for the LifeSmart **global staff profile** issued
by [accounts.lifesmartfinance.com](https://accounts.lifesmartfinance.com).

See [`docs/GLOBAL-PROFILE.md`](../../docs/GLOBAL-PROFILE.md) for per-app adoption.

```ts
import {
  fetchProfile,
  renderProfileChip,
  PROFILE_CHIP_CSS,
} from "@lifesmart-financial-literacy/profile-client";

// OIDC apps (Buzzer, networth, SPZero): use the access token + userinfo
const profile = await fetchProfile({
  kind: "userinfo",
  accessToken,
  userinfoUrl: `${issuer}/oauth2/userinfo`,
});

// Cookie apps on *.lifesmartfinance.com
const mine = await fetchProfile({ kind: "session", accountsUrl: "production" });

if (profile) {
  document.getElementById("who")?.appendChild(renderProfileChip(profile));
}
```

Staff accounts only. Pupils and guests are not covered by this package.

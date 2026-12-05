# @lifesmart-financial-literacy/permissions

Catalogue of LifeSmart SSO permissions, ordered **access levels**
(Owner > Admin > Leadership > Staff > Intern > Viewer), effective-permission
evaluation (roles ∪ grants, deny wins), and a **flag-gated** helper for
downstream apps. See `docs/ACCESS-LEVELS.md`.

The accounts app at `accounts.lifesmartfinance.com` enforces these immediately
for its own `/admin` area. Other apps (Buzzer, Financial Quiz, Net Worth, SPZero,
Home) must leave enforcement **off** until Humza approves.

## Claim

OIDC ID tokens and userinfo include a `permissions` string array when the
client requests the `profile` or `permissions` scope. Owners get `"*"` plus
every current catalogue key. Use `hasPermission` / `hasKey` so wildcard grants
are honoured.

`ALWAYS_OWNER_EMAILS` (`humzab1711@hotmail.com`, `ali@lifesmartfinance.com`) is
the single source for accounts that always resolve to Owner. `PROTECTED_ADMIN_EMAILS`
is an alias of that list.

## Downstream flag (default off)

Set `LIFESMART_PERMISSIONS_ENFORCED` to `"true"` only after approval.
When it is off, or when a signed-in person has no `permissions` claim
(typical for a teacher who only has a local app role), keep existing local
gates so nothing changes for current users.

```ts
import {
  ENFORCEMENT_FLAG,
  hasPermission,
  permissionsFromClaims,
} from "@lifesmart-financial-literacy/permissions";

const enforced = env.LIFESMART_PERMISSIONS_ENFORCED === "true";
const granted = hasPermission(
  permissionsFromClaims(idTokenClaims),
  "buzzer.billing.manage",
  enforced,
);
if (granted === null) {
  // Flag off, or no SSO permissions claim: use the app's existing role check.
} else if (!granted) {
  return c.json({ error: "FORBIDDEN" }, 403);
}
```

Suggested wrangler default (production and staging):

```toml
LIFESMART_PERMISSIONS_ENFORCED = "false"
```

Suggested first checks, once the flag is on:

- Buzzer staff routes: `buzzer.staff.view` / `buzzer.staff.manage`
- Buzzer school linking: `buzzer.schools.link`
- Buzzer billing and exports: `buzzer.billing.manage`, `buzzer.data.export`
- Financial Quiz admin console: `fq.admin`
- Platform Wrapped: `wrapped.view_all`

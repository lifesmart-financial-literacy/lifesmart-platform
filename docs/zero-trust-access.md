# Cloudflare Access (Zero Trust) for staging

All LifeSmart **staging** sites sit behind Cloudflare Access. Production hostnames are not protected.
Team domain: `summer-unit-a6c6.cloudflareaccess.com`.

## Who gets in

Login method: **one-time PIN** (emailed code). Policy `LifeSmart registered users (allow)`:

- any email ending in `@lifesmartfinance.com`, or
- members of the Access group `lifesmart-registered-staff` (registered staff/admins on other domains).

Automation (CI, Lighthouse, agents) uses the service token **`lifesmart-staging-automation`** with the
`non_identity` policy `lifesmart-staging-automation (service auth)`. Send its credentials as headers:

```
CF-Access-Client-Id: <client id>
CF-Access-Client-Secret: <client secret>
```

Store them only as CI/Worker secrets (`CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`). Never commit them.
Rotate the token (expires after one year) in Zero Trust > Access > Service Auth.

## Applications

One Access application per site, each covering its custom domain, `*.workers.dev` / `*.pages.dev` URLs and
preview aliases: Accounts, SPZero, Marketing, Buzzer/Live, Financial Quiz and Net Worth (staging), Budget and
Home (staging, including `*.…-staging.pages.dev`), plus Pages preview wildcards (`*.<project>.pages.dev`) for
the production Pages projects budget, home, financial-quiz, lifebalance and balinca. Production custom
domains and the bare `<project>.pages.dev` production URLs are unprotected.

Known exceptions: `networth-tool-api-staging.lifesmart.workers.dev` is left open because the staging web app
calls it cross-origin from the browser (it has its own auth and CORS allow-list); `lifesmart-previews` is not covered.

## Keeping the group in sync

`scripts/sync-access-group.mjs` rebuilds the group from the accounts database. Disabled (banned) users drop
out on the next run, so run it after disabling an account.

```
CF_API_TOKEN=... CF_ACCOUNT_ID=... DATABASE_URL=... node scripts/sync-access-group.mjs --dry-run
CF_API_TOKEN=... CF_ACCOUNT_ID=... DATABASE_URL=... node scripts/sync-access-group.mjs
```

Output is counts only. The token needs _Access: Organizations, Identity Providers, and Groups Edit_.
Domain users (`@lifesmartfinance.com`) are allowed by the domain rule; disabling one of those needs removing
them from the domain rule path, so for hard revocation of a domain account use an Access block policy or
revoke their sessions in Zero Trust.

## Option: accounts as the identity provider

accounts.lifesmartfinance.com publishes OIDC discovery at `/api/auth/.well-known/openid-configuration`
(client_secret_basic/post, JWKS at `/api/auth/jwks`, ID tokens signed with EdDSA). Access's generic OIDC
provider could use it, which would tie staging access to real LifeSmart accounts. Not built; verify first
that Access accepts EdDSA-signed ID tokens.

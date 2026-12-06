# Cloudflare Access (Zero Trust) for staging

All LifeSmart **staging** sites sit behind Cloudflare Access. Production hostnames are not protected.
Team domain: `summer-unit-a6c6.cloudflareaccess.com`.

## Who gets in

Login method: **one-time PIN** (emailed code). Policy `LifeSmart staging founders (allow)` matches only these emails:

- `humzab1711@hotmail.com`
- `ali@lifesmartfinance.com`
- `paras@celestify.com`
- `carlynlowkee@gmail.com`

The old domain rule (`@lifesmartfinance.com`) and the `lifesmart-registered-staff` group no longer grant access. Add or remove a person by editing that reusable policy; it is attached to every staging application.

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
preview aliases: Accounts, SPZero, Marketing, Buzzer/Live, Keep the Cafe Open, Financial Quiz and Net Worth (staging), Budget and
Home (staging, including `*.…-staging.pages.dev`), plus Pages preview wildcards (`*.<project>.pages.dev`) for
the production Pages projects budget, home, financial-quiz, lifebalance and balinca. Production custom
domains and the bare `<project>.pages.dev` production URLs are unprotected.

Known exceptions: `networth-tool-api-staging.lifesmart.workers.dev` is left open because the staging web app
calls it cross-origin from the browser (it has its own auth and CORS allow-list); `lifesmart-previews` is not covered.

The ops dashboard is also behind the same two policies, including its production hostname, because it is not a public product:

- `servers.lifesmartfinance.com`
- `servers-staging.lifesmartfinance.com`

## Disable / re-enable from accounts

When a LifeSmart account is disabled in the accounts admin (or admin API), the Worker can also cut
staging Access immediately - optional and env-driven:

| Binding                 | Kind           | Purpose                                                                                                        |
| ----------------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| `CF_ACCOUNT_ID`         | var            | Cloudflare account id                                                                                          |
| `CF_API_TOKEN`          | secret         | Token with **Access: Organizations, Identity Providers, and Groups Edit** and **Access: Organizations Revoke** |
| `CF_ACCESS_STAFF_GROUP` | var (optional) | Default `lifesmart-registered-staff`                                                                           |
| `CF_ACCESS_DENY_GROUP`  | var (optional) | Default `lifesmart-disabled-accounts`                                                                          |

If either account id or token is unset, Access sync is skipped cleanly and the audit record notes
`cloudflareAccess: { skipped: true, reason: "not_configured" }`.

On **disable**:

1. Remove the email from the staff group (no-op if absent).
2. For `@lifesmartfinance.com` users, add them to the deny group (domain allow rules still match them
   otherwise).
3. Revoke their Access sessions (`POST …/access/organizations/revoke_user`).

On **enable**, reverse: remove from the deny group, and put eligible non-domain staff/admins back in
the staff group. Result is written into the `user.disabled` / `user.enabled` audit detail.

### One-time deny policy (domain users)

Create Access group `lifesmart-disabled-accounts` (empty is fine; the Worker creates/updates it).
On every staging Access application, add a **Deny** policy above the allow policy, matching that
group (name e.g. `Disabled LifeSmart accounts`). Without this, domain users can still pass the
`@lifesmartfinance.com` allow rule after disable until their Access session expires - session revoke
still helps immediately.

## Keeping the group in sync

`scripts/sync-access-group.mjs` rebuilds the staff group from the accounts database. Disabled (banned)
users drop out on the next run (useful after CLI disables, which do not call the Cloudflare API).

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

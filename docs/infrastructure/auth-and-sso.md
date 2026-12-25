# Auth and SSO

Design: [ADR 0001 - single sign-on](../adr/0001-single-sign-on.md).
How to add an app: [Add SSO to an app](../add-sso-to-an-app.md).
Accounts service: [apps/accounts/README.md](../../apps/accounts/README.md).

**Standing rule:** every app keeps its existing login. LifeSmart SSO is
additive, behind a per-app flag, and reversible.

## Accounts service

People sign up or sign in at
[accounts.lifesmartfinance.com](https://accounts.lifesmartfinance.com)
(staging: [staging-accounts.lifesmartfinance.com](https://staging-accounts.lifesmartfinance.com)).

It is a Cloudflare Worker running Better Auth on Neon. It stores users,
sessions, linked logins, email-confirmation tokens, registered OIDC clients
(`oauth_client`), and which Firebase uid each person has in each Firebase
project (`firebase_link`). Passwords and client secrets are stored only as
hashes.

The session cookie is `HttpOnly; Secure; SameSite=Lax; Domain=lifesmartfinance.com`.
Production uses prefix `lifesmart`; staging uses `lifesmart-staging`, so a
staging sign-in never overwrites the production cookie.

Useful routes: `/sign-in`, `/sign-up`, `/sign-out`, `/forgot-password`,
`/reset-password`, `/api/session`, `/api/firebase-token`, `/api/health`,
and `/api/auth/*` (Better Auth, including the OIDC provider).

Sign-in itself does not require a confirmed email (so existing users are not
locked out). Linking to an existing app account does.

**Google sign-in on the accounts site** uses one OAuth web client in GCP
project `lifesmart-accounts`, currently owned by `humzabutt1711@gmail.com`
(ownership can be moved later). Better Auth default scopes are `email`,
`profile` and `openid`. The **Continue with Google** button appears when
both Worker secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set
(they are, on production and staging).

Authorised redirect URIs:

- `https://accounts.lifesmartfinance.com/api/auth/callback/google`
- `https://staging-accounts.lifesmartfinance.com/api/auth/callback/google`
- `http://localhost:8787/api/auth/callback/google` (local `npm run dev`)

Authorised JavaScript origins: the same three origins without the path.

**Microsoft sign-in on the accounts site** is for schools on Microsoft 365. **Continue with
Microsoft** appears when both `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` are set. To set
it up in the [Entra admin centre](https://entra.microsoft.com):

1. App registrations, New registration. Choose accounts in any organisational directory and
   personal Microsoft accounts.
2. Add the Web redirect URIs `https://accounts.lifesmartfinance.com/api/auth/callback/microsoft` and
   `https://staging-accounts.lifesmartfinance.com/api/auth/callback/microsoft`.
3. Token configuration, Add optional claim, ID: add `email` and `xms_edov`. If `xms_edov` is not in
   the list, add it to `optionalClaims.idToken` in the app's manifest.
4. Certificates & secrets, New client secret. Note when it runs out.
5. Put the application ID and the secret in the two Worker secrets.
6. Try it on staging with a real school account before production.

`xms_edov` says that the domain of the address belongs to the Microsoft customer who vouches for it.
Any Microsoft customer can type any address on an account, so without that claim we never join an
existing account or accept an invitation by email. Those people sign in the way they do now, then
connect Microsoft on their Sign-in methods page. Do not add Microsoft to `trustedProviders`.

**A code by email** is offered whenever email is set up. It only works for people who already have an
account, still asks for the second step, and lasts 10 minutes. An unconfirmed address gets the usual
confirmation link instead.

**What an organisation allows** is on its Sign-in rules page. Once someone types their address, the
sign-in page hides what the organisation with that domain does not allow.

New apps never need a Google or Microsoft change; only accounts does. An app's own
existing “Sign in with Google” (Net Worth, or Firebase Google on Home,
Financial Quiz and Balinca) keeps its own client.

Invite-only sign-up and an accounts admin area are being added separately
and are not documented as live behaviour until that work lands.

## Two integration patterns

| Pattern                                          | Used by                        | How it works                                                                                                                                                                                   |
| ------------------------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OIDC** (“Sign in with your LifeSmart account”) | Buzzer, Net Worth Tool, SPZero | The app redirects to accounts, gets a one-time code, and swaps it (client id + secret) for the person's name and email. The app then signs them into its **own** account system                |
| **Firebase custom-token bridge**                 | Home, Financial Quiz           | The app is on `*.lifesmartfinance.com`, so it can read the shared cookie. It calls `POST /api/firebase-token` and signs in with `signInWithCustomToken`. Firestore and its rules do not change |

OIDC issuer:

- Production: `https://accounts.lifesmartfinance.com/api/auth`
- Staging: `https://staging-accounts.lifesmartfinance.com/api/auth`

Discovery: `<issuer>/.well-known/openid-configuration`.
Scopes: `openid profile email` (accounts also offers `offline_access`).

## Linking and safeguards

A LifeSmart user is matched to an existing app account **by email**, and only
when the email is confirmed on both sides. Otherwise a new normal user is
created, or an unconfirmed local account sees “account not linked” and keeps
the old login. This stops someone taking over an account by signing up with
someone else's address.

Admin access is never granted through SSO in any app.

App-specific gates still apply after SSO:

- **Buzzer** - the person must already be on the teacher access list (`/staff`).
- **Financial Quiz** - non-admin users only see games they have been granted
  in the admin console.
- **SPZero** - SSO users get the ordinary user role, not admin.

## Flags (one switch per app and environment)

| App            | Flag                                                                 | Where                                                                                   | Staging                                                                        | Production                                                                                                                                                                                      |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts       | `OIDC_PROVIDER_ENABLED`                                              | wrangler vars                                                                           | `"true"`                                                                       | `"true"`                                                                                                                                                                                        |
| Buzzer         | `LIFESMART_SSO_ENABLED`                                              | wrangler vars (`apps/api/wrangler.toml`)                                                | `"true"`                                                                       | `"true"` (top-level default is `"false"`; the named envs turn it on)                                                                                                                            |
| Net Worth      | `LIFESMART_SSO_ENABLED`                                              | `apps/api/wrangler.{staging,production}.toml`                                           | `"true"`                                                                       | `"true"`                                                                                                                                                                                        |
| SPZero         | `LIFESMART_SSO_ENABLED`                                              | `website/wrangler.jsonc`                                                                | `"true"`                                                                       | `"true"`                                                                                                                                                                                        |
| Financial Quiz | `LIFESMART_SSO_ENABLED`                                              | `wrangler.toml`                                                                         | `"true"`                                                                       | File default is **`"false"`**. Production is currently turned on at deploy time with `--var LIFESMART_SSO_ENABLED:true`. A plain `wrangler deploy --env=` without that var will hide the button |
| Home           | `VITE_SSO_ENABLED`, `VITE_ACCOUNTS_URL`, `VITE_SSO_FIREBASE_PROJECT` | Build-time (`.env` / GitHub vars `SSO_ENABLED`, `ACCOUNTS_URL`, `SSO_FIREBASE_PROJECT`) | Use `VITE_ACCOUNTS_URL=staging` and serve from a `*.lifesmartfinance.com` host | Repo vars currently `SSO_ENABLED=true`, `ACCOUNTS_URL=production`, `SSO_FIREBASE_PROJECT=lifesmart-home`. Home must be rebuilt to change this                                                   |

OIDC apps also have wrangler vars `LIFESMART_SSO_ISSUER` and secrets
`LIFESMART_SSO_CLIENT_ID` / `LIFESMART_SSO_CLIENT_SECRET`.

Home escape hatch during rollout: `?legacy=1` on a Home URL uses the old
Firebase login for that tab (`?legacy=0` to undo).

To switch SSO off for one app: set its flag to `"false"` and redeploy (Home:
rebuild). The button disappears and existing logins are unchanged. For an
emergency stop at the source, from `apps/accounts`:

```sh
npm run sso:remove-client -- --env production --app <app> --disable --yes
```

## Adding a new app

From `apps/accounts`:

```powershell
npm run sso:add-client -- --env staging --app myapp --name "My App" `
  --origin https://myapp-staging.lifesmartfinance.com --database-url-file $HOME\accounts-staging-url.txt
```

Companion commands: `sso:list-clients`, `sso:remove-client` (optional
`--disable`), `sso:firebase-projects`. The generated secret is written only
to an `--out` file (never printed) and must be stored as a Cloudflare secret,
then the file deleted. Full checklist: [add-sso-to-an-app.md](../add-sso-to-an-app.md).

OIDC callback path for Better Auth apps is
`<origin>/api/auth/callback/lifesmart`.
Buzzer's production callback is
`https://lifesmart.live/api/auth/oauth2/callback/lifesmart`.

## How people get an account today

There is no “invite this person” button yet. A person:

1. Signs up at accounts.lifesmartfinance.com with email and password, or
   Continue with Google.
2. Confirms their email from the Resend message.
3. In an app, presses “Continue with your LifeSmart account”.

Teachers still need Buzzer access and Financial Quiz game grants as above.

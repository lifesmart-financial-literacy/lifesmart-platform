# Replacing secrets

How to replace each secret of the accounts app without locking anyone out. Names and places are in
[secrets](./secrets.md). Practise each one on staging first, and write the date in the table.

| Secret                      | Replace                      | What people notice                    | Last practised on staging |
| --------------------------- | ---------------------------- | ------------------------------------- | ------------------------- |
| `BETTER_AUTH_SECRET(S)`     | Every year, or after a leak  | Nothing (after a leak: sign in)       | Not yet                   |
| Key that signs app tokens   | By itself, every 90 days     | Nothing                               | Not yet                   |
| `DATABASE_URL`              | Every year, or after a leak  | Nothing                               | Not yet                   |
| `GOOGLE_CLIENT_SECRET`      | Every year, or after a leak  | Nothing                               | Not yet                   |
| `MICROSOFT_CLIENT_SECRET`   | Before the end date in Entra | Nothing                               | Not set yet               |
| `FIREBASE_SERVICE_ACCOUNTS` | Every 90 days, or after leak | Nothing                               | Not yet                   |
| `RESEND_API_KEY`            | Every year, or after a leak  | Nothing                               | Not yet                   |
| `KEYS_INTROSPECT_SECRET`    | Every year, or after a leak  | See below                             | Not yet                   |
| `ANALYTICS_API_KEY`         | Every year, or after a leak  | Nothing                               | Not yet                   |
| App client secrets          | Every year, or after a leak  | That app's sign-in fails for a moment | Not yet                   |
| `CLOUDFLARE_API_TOKEN`      | Every year, or after a leak  | Nothing                               | Not yet                   |

Commands run from `apps/accounts`. Add `--env staging` for staging, `--env ""` for production.

## The main secret

`BETTER_AUTH_SECRET` signs cookies and encrypts what we store: two-step codes, webhook secrets,
organisations' sign-in secrets, and the key that signs tokens for apps.

Newer versions sit beside it, one in each secret: `BETTER_AUTH_SECRET_V1`, then `_V2`. The newest
signs and encrypts. The others, and `BETTER_AUTH_SECRET`, still count for what they made.
(`BETTER_AUTH_SECRETS` is the same in one value, `2:<newest>,1:<older>`. The command below does not
work beside it.)

They live only on the Cloudflare Worker. A release keeps the ones it is not given, so GitHub needs no
copy. Never roll back to a Worker version from before a replacement: it does not have the new secret.

### Every year

1. Look first, which changes nothing: `npm run rotate-auth-secret -- staging`
2. Do it: `npm run rotate-auth-secret -- staging --yes`. It makes the new secret, sends it straight to
   Cloudflare and never shows it. It stops if the live version is too old to use it.
3. Open **Admin, System**. "Secrets" counts the stored values that still need the old secret. An
   hourly job moves them. Wait for it to say that nothing does.
4. Wait 30 days more, which is the longest anyone stays signed in without coming back.
5. Remove the old one: `npx wrangler secret delete BETTER_AUTH_SECRET --env staging`, or the older
   `_V` number next time. Remove `ACCOUNTS_BETTER_AUTH_SECRET` from GitHub too if it is there, or
   the next release from Actions puts it back.

People with "remember this device" are asked for their second step once more. Links in emails that
were already sent, to confirm an address or reset a password, stop working: ask for a new one.

### After a leak

Whoever has the old secret can make cookies, so its signatures must stop counting now.

1. Steps 1 and 2 above, and set the variable `BETTER_AUTH_OLD_SIGNATURES = "refuse"` in
   `wrangler.toml` in the same release. Everyone is signed out. Nothing stored is lost.
2. Replace the key that signs app tokens: `npm run sso:rotate-signing-key -- --env production --revoke --yes --database-url-file <f>`
3. If the leak could include the database, everything encrypted in it could be read too. Replace
   the webhook secrets, ask organisations for new client secrets, and reset two-step sign-in for
   staff.
4. When **Admin, System** says nothing needs the old secret, remove it straight away, and then the
   variable.

## The key that signs tokens for apps

It is replaced by itself every 90 days. The old one stays published for 30 days, so apps can still
check tokens it signed. Apps that use `@lifesmart/auth-server` or any standard library fetch the
new one by themselves.

To replace it early: `npm run sso:rotate-signing-key -- --env production --yes --database-url-file <f>`.
Add `--revoke` only after a leak: tokens it signed stop working at once, and apps ask people to
sign in again.

## The database password

1. In the Neon console, add a second role with the same rights. Do not reset the first one yet.
2. `npx wrangler secret put DATABASE_URL`, then `npm run smoke -- <site>`.
3. Update `ACCOUNTS_DATABASE_URL` and `ACCOUNTS_DIRECT_DATABASE_URL` in GitHub.
4. Remove the first role. After a leak, do this without waiting.

## Google

Google lets a client have two secrets. Add the second in the Google Cloud console (project
`lifesmart-accounts`), put it with `wrangler secret put GOOGLE_CLIENT_SECRET`, sign in with Google
once, then disable and delete the first.

## Firebase service accounts

Each has its own key. Add a second key in the Google Cloud console, replace that entry in the JSON,
put the whole JSON again, open Home or the Quiz while signed in, then delete the first key.

## Resend

Make a second API key with sending access only, put it, send yourself the welcome email from
**Admin, Onboarding**, then delete the first.

## API keys between our own services

`ANALYTICS_API_KEY` takes several, separated by commas: add the new one, change the caller, remove
the old one. `KEYS_INTROSPECT_SECRET` takes one, so change it here and in the calling app within the
same minute. Between the two, checking an API key fails.

## An app's client secret

**Admin, Apps**, open the app, replace its secret, and put the new one in the app straight away.
Sign-in to that app fails in between; people already signed in to it notice nothing.

## Cloudflare

Make a second token with the same permissions, change it in the GitHub environments, run a staging
release, then delete the first.

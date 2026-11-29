# Who can create a LifeSmart account (invites, admin, CLI)

`accounts.lifesmartfinance.com` is **invite only** in staging and production
(`SIGNUP_MODE = "invite"` in `apps/accounts/wrangler.toml`). Set it to `"open"` to let anyone sign up.

## The rules (enforced by the server, not just the page)

Every way an account can be created (email + password sign-up, first Google sign-in) goes
through one Better Auth hook (`databaseHooks.user.create.before` in `apps/accounts/src/auth.ts`).
A new account is allowed only when:

1. **It has an invite.** Email + password sign-ups must come from the invite link itself (the
   link's token is checked, and must match the email), so nobody can claim an invited address
   before the real person does. A first Google sign-in is allowed when there is a pending invite
   for that Google-verified email. An invited email is marked confirmed straight away.
2. **Its email domain is on the allowlist** (for example a school's domain). Empty by default.
3. **It is an existing Home user** being migrated on their first sign-in (their Firebase
   password is checked), so nobody who already had an account is locked out.

Everyone else sees "You need an invite" (and Google sign-ups land on `/error?error=invite_required`).
Existing accounts keep signing in as normal. Invite links last 7 days; inviting the same email
again replaces the old link.

## The admin area: `/admin`

Staff with the `admin` role (column `user.role`) get **Admin** at
`https://accounts.lifesmartfinance.com/admin` (staging: `staging-accounts…/admin`):

- **Invite** someone by email (optional name): they get a branded email with a set-up link that
  prefills their name and email. Resend or revoke pending invites.
- **Users**: search, disable (signs them out everywhere and blocks sign-in) and enable.
- **Allowed domains**: add or remove.
- **Activity**: the audit log of every admin action (who, what, when, IP).

Admin actions are same-origin only, limited to 30 changes a minute per admin, and logged to
`audit_log`. Better Auth's own `/api/auth/admin/*` routes are switched off, so the audited
endpoints under `/api/admin/*` are the only way in.

A disabled user's other tabs may stay signed in for up to 5 minutes (the session cookie cache).
New Firebase tokens are refused straight away. Apps on other domains (Buzzer, via OIDC) keep their
own session until it expires.

## The same from a terminal

From `apps/accounts`, with the accounts database URL for that environment in a file (or `DATABASE_URL`).
Production changes need `--yes`; every change is audit-logged as `cli:<your username>`.

```sh
npm run sso:invite -- --env staging --email teacher@school.org --name "Ms Teacher" --database-url-file ../../.secrets/accounts-staging.url
#   emails the invite if RESEND_API_KEY / --resend-key-file is given; otherwise writes the link
#   to --out (default invite-<email>.txt, mode 600). Send it yourself, then delete the file.
npm run sso:invites       -- --env staging --database-url-file <file>
npm run sso:revoke-invite -- --env staging --email teacher@school.org --database-url-file <file>
npm run sso:domains       -- --env staging --add school.org.uk --note "Pilot school" --database-url-file <file>
npm run sso:domains       -- --env staging --remove school.org.uk --database-url-file <file>
npm run sso:users         -- --env production --q smith --database-url-file <file>
npm run sso:disable-user  -- --env production --email someone@example.com --yes --database-url-file <file>
npm run sso:enable-user   -- --env production --email someone@example.com --yes --database-url-file <file>
npm run sso:make-admin    -- --env production --email colleague@lifesmartfinance.com --yes --database-url-file <file>
npm run sso:make-admin    -- --env production --email colleague@lifesmartfinance.com --revoke --yes --database-url-file <file>
```

Get the URL from the Neon console (project `lifesmart-accounts` or `lifesmart-accounts-staging`,
**Connect**). Delete the file when you're done. Needs Node 22.18 or newer.

## Set-up checklist (already done for staging and production)

1. Apply `migrations/0003_access.sql` (`DATABASE_URL=… npm run db:migrate`, idempotent).
2. Deploy the Worker (`SIGNUP_MODE`, `PRIVACY_URL` and optional `TERMS_URL` are in `wrangler.toml`).
3. Make the first admin: `npm run sso:make-admin -- --env production --email … --yes`.

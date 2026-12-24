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

- **Invite** someone by email (optional name, job title and employee type): they get a branded
  email with a set-up link that prefills their name and email. Title and type are stored on the
  invite and copied to the account when they accept. Resend or revoke pending invites.
- **Users**: search, disable (gated by `accounts.users.disable`: signs them out everywhere,
  revokes OIDC tokens and any API keys they created, blocks sign-in / SSO, and optionally cuts
  Cloudflare Access for staging - see `docs/zero-trust-access.md`) and enable. Optional reason
  is stored on the account and in the audit log. Set a job title and employee type (intern,
  full-time, part-time, fractional, contractor). These are a staff profile, not a permission;
  `user.role` stays `admin` or `user`.
- **Email log**: every email this site sends (invites, confirmation, password reset), with Resend
  id and delivery status. Statuses update from a Resend webhook (`/api/webhooks/resend`, secret
  `RESEND_WEBHOOK_SECRET`) or from **Refresh** (Resend API). Filter by status (including bounced,
  delayed, complained), search, and page 50 at a time. Open a row to resend an invite or copy a
  fresh invite link (`accounts.invites.send`). Export the current filter as CSV with
  `accounts.email_log.export` (the download is itself written to the audit log).
- **Allowed domains**: add or remove.
- **Audit log**: every admin or CLI action (who, what, when, IP, request id), including invites and
  staff profile changes. Filter by actor, action type, target person or organisation, and date
  range (sticky day headers, 50 rows per page). Open a user and tap **Last 7 days of activity**
  to jump to that filter. Export the current filter as CSV with `accounts.audit.export` (audited as
  `audit.exported`).

### Log retention

Audit rows are kept for 365 days and email rows for 180 days by default (minimum 30, maximum
3650). Admins with `accounts.audit.export` can change this on the audit log page
(`POST /api/admin/logs/settings`). A Worker cron at 03:15 UTC deletes older rows (`logs.purged`).
The same clean-up also runs when someone opens the audit or email log if it has not run in the
last 12 hours. Apply `migrations/0020_log_filters.sql` before relying on request ids or
retention. Do not apply that migration to production from this change; wait for the usual
migrate-on-deploy path.

Admin actions are same-origin only, limited to 30 changes a minute per admin, and logged to
`audit_log`. Better Auth's own `/api/auth/admin/*` routes are switched off, so the audited
endpoints under `/api/admin/*` are the only way in.

A disabled user's other tabs may stay signed in for up to 5 minutes (the session cookie cache).
New Firebase tokens are refused straight away. OIDC access tokens, refresh tokens, userinfo and
introspection for that user are revoked immediately, so SSO into every app stops (each app may
still show its own local session until it re-checks the token).

## The same from a terminal

From `apps/accounts`, with the accounts database URL for that environment in a file (or `DATABASE_URL`).
Production changes need `--yes`; every change is audit-logged as `cli:<your username>`.

```sh
npm run sso:invite -- --env staging --email teacher@school.org --name "Ms Teacher" --title "Teacher" --type intern --database-url-file ../../.secrets/accounts-staging.url
#   emails the invite if RESEND_API_KEY / --resend-key-file is given; otherwise writes the link
#   to --out (default invite-<email>.txt, mode 600). Send it yourself, then delete the file.
#   The email is written to email_log when it actually sends.
npm run sso:invites       -- --env staging --database-url-file <file>
npm run sso:emails        -- --env staging --database-url-file <file>
npm run sso:set-staff     -- --env production --email colleague@lifesmartfinance.com --title "CEO" --type full-time --yes --database-url-file <file>
#   If there is no account yet, a pending invite is updated instead (applied on accept).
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

## Two-step sign-in and passkeys (ENG-35)

Staff can add a passkey (Face ID, Touch ID, Windows Hello, a security key) and/or an authenticator
app (TOTP, with 10 one-time backup codes) on **Security**. There is no "remember this device": a
code or passkey is asked for at every password sign-in.

**Who must have one.** Employees who are owner, admin or leadership level, hold the legacy admin
flag, or hold any `accounts.users.*` or `api_keys.*` permission. Pupils and ordinary staff may opt in.

**Grace and enforcement.** The first time the server sees a required person with no factor it starts a
14 day grace period (table `mfa_grace`, never restarted). During grace they see a banner on every
account page. After it they are _blocked_: they can still sign in and reach Security, but admin
access is withheld everywhere (admin API returns 403 `MFA_REQUIRED`, `/admin` redirects, roles and
permissions are removed from `/api/session`, OIDC and Firebase claims). Adding a factor restores
access immediately. A required person cannot remove their last factor (400 `MFA_REQUIRED_FOR_ROLE`).

**Intended behaviour: Google sign-in.** Signing in with Google skips the two-step challenge on
purpose (Google does its own). It is recorded as amr `["fed"]` and is not counted as a strong
factor. Admin enforcement still applies: a required person with no factor of their own is blocked
from admin access however they signed in.

**Enrolling ends other sessions.** When someone adds an authenticator app or a passkey, all their
other sessions are deleted, so every other browser must sign in again (and now meets the challenge).
The session that made the change stays. `/api/session` reads the database, not the cookie cache, so
apps see this at once.

**Token claims.** ID token and userinfo carry `lifesmart_auth: { amr, acr, mfa }`
(`urn:lifesmart:acr:mfa` or `urn:lifesmart:acr:basic`). The provider reserves top-level `acr`/`amr`.
`/api/session` returns `auth` and `mfa`.

**Compliance.** `GET /api/admin/mfa` (needs `accounts.users.view`) lists who is compliant, in grace
or blocked. Terminal: `npm run sso:mfa-status -- --env production --database-url-file <f>`.

### Recovery (lost phone, lost passkey, no backup codes)

1. The person tries a backup code first (single use, audited as `mfa.backup_code.used`).
2. Otherwise a support-assisted reset. Verify identity out of band first. An admin or owner with
   `accounts.users.mfa_reset` calls `POST /api/admin/users/:id/mfa-reset` with a `reason` (min 5
   characters). It removes the authenticator app and all passkeys, signs the person out everywhere,
   audits `mfa.reset` and emails them. Self-reset is refused, and only an owner can reset an owner.
3. Break-glass when no admin can sign in (for example the only owner):

```bash
npm run sso:mfa-reset -- --env production --email person@example.com \
  --reason "Lost phone, ticket SUP-1" --yes --database-url-file <f> [--resend-key-file <f>]
```

The person then signs in with their password and adds a new factor on Security (inside the grace
window if it has not run out, otherwise they are blocked from admin until they do).

### Deploy notes

Migration `0017_two_factor_passkeys.sql` (idempotent) must be applied before the new Worker serves
traffic: the staging deploy workflow runs `db:migrate` by default, and production runs it when
`migrate` is true on the manual dispatch. WebAuthn is bound to the `ACCOUNTS_URL` hostname, so a
passkey made on staging does not work on production.

## Set-up checklist (already done for staging and production)

1. Apply `migrations/*.sql` (`DATABASE_URL=… npm run db:migrate`, idempotent; includes
   `0004_email_log_and_staff.sql`).
2. Deploy the Worker (`SIGNUP_MODE`, `PRIVACY_URL` and optional `TERMS_URL` are in `wrangler.toml`).
3. Make the first admin: `npm run sso:make-admin -- --env production --email … --yes`.

## Roles and permissions

See **`docs/ACCESS-LEVELS.md`** for the tiered model
(Owner > Admin > Leadership > Staff > Intern > Viewer).

The legacy `user.role` column stays `admin` or `user` so existing logins keep working.
**Owner** and **Admin** map to that flag. The last owner and last admin cannot be
removed. Always-owner emails (`humzab1711@hotmail.com`, `ali@lifesmartfinance.com`)
always resolve to Owner and cannot be demoted or disabled.

Custom roles live in `role` / `role_permission` / `user_role`. Invites can carry roles
(`invite_role`); they are copied onto the user when the invite is accepted. Per-person
overrides (`permission_override`) grant or deny a single permission; **deny wins**.
Effective permissions are the union of a person's roles, plus grants, minus denials.
The Admin role (and the legacy admin flag) means every catalogue key, including ones
added later. Protected admin accounts also ignore denials.

The catalogue and default roles (Admin, Leadership, Staff, Intern) are defined in
`packages/permissions`. The accounts `/admin` area enforces the relevant
`accounts.*` permissions immediately. Other LifeSmart apps must keep
`LIFESMART_PERMISSIONS_ENFORCED` off until Humza approves; see
`packages/permissions/README.md`.

OIDC ID tokens and userinfo include a `permissions` array when the client requests
the `profile` or `permissions` scope.

```bash
npm run sso:roles            -- --env production --database-url-file <file>
npm run sso:invite           -- --env production --email intern@… --name "…" --title Intern --type intern --roles intern --yes --database-url-file <file>
npm run sso:set-roles        -- --env production --email a@b.co --roles leadership --yes --database-url-file <file>
npm run sso:set-override     -- --env production --email a@b.co --permission wrapped.view_all --effect grant --reason "EA" --yes --database-url-file <file>
npm run sso:seed-permissions -- --env production --yes --database-url-file <file>
```

Migration `0005_permissions.sql` creates the tables. `ensureSystemRoles` (Worker
startup / `sso:seed-permissions`) inserts the four default roles if missing.

## Organisations

Employees and customers are two different kinds of account. An employee
(`principal = employee`) keeps the access ladder above. An external person
(`principal = external`) never receives Owner, Admin, Leadership, Staff, Intern
or Viewer. Their tools are whatever is turned on for the organisation they
belong to, and only while that organisation is active and the tool is in date.

Schools, trusts, businesses, charities and partners are organisations. A trust
groups schools in the admin list; it does not inherit their tools. One login
can belong to more than one organisation. Pupils still do not get accounts.

Create one from **Admin → Organisations**, or from `apps/accounts`:

```bash
npm run orgs:create -- --env staging --name "North School" --kind school --domain north.school --signup invite --tool live --email head@north.school --org-role owner --database-url-file <file>
npm run orgs:entitle -- --env staging --slug north-school --tool financial-quiz --status trial --database-url-file <file>
npm run orgs:invite -- --env staging --slug north-school --email teacher@north.school --role member --database-url-file <file>
```

A domain attached to an organisation does not create a staff account, even if it
is also on the employee allowlist. Someone who already has a staff account is
not added as a customer; open a support session instead. Support does not use a
seat and does not put the employee on the organisation's member list.

### The organisation portal

Owners and admins run their own organisation at `/org`, apart from the staff console. LifeSmart
staff use **Admin**; they cannot open the portal unless they view it as someone (read only).

- **Who can do what.** Owners do everything. Admins run people, groups, tools, domains, branding
  and contacts, but cannot touch owners or the sign-in rules. A group manager is an ordinary member
  who looks after who is in their own groups. There is always at least one owner.
- **Domains.** Anyone can add a domain; it counts only once proven, with a TXT record
  `lifesmart-verify=<token>` on the domain itself or by staff who give a reason. We look for the
  record every day and stop trusting the domain after a week without it. People join by domain only
  after confirming their own email address.
- **Seats.** One seat is one person who can open the tool: everyone, or the people and groups it is
  shared with, plus owners and admins. The view `organisation_tool_user` is the one definition. A
  change that would go over the limit is refused. Lowering the limit below what is used removes
  nobody; it only stops new people. Owners and admins get an email at 80% and when it is full.
- **Ending.** Reminders go to owners and the billing contact. A tool can keep working for up to 90
  grace days after its end date.
- **Sign-in rules.** Two-step sign-in, session length, password length, networks and ways to sign
  in. Someone in several organisations is under the strictest of each. A trust can apply its rules
  to its schools. Passkeys are always allowed.
- **Trusts.** Each school chooses whether its trust sees nothing, looks, or manages.
- **Branding.** Name, logo, colour, reply address and the wording of invites and the welcome email.
  `/o/<web name>` is the organisation's own sign-in page. Email still comes from LifeSmart's
  address.
- **Requests.** `/admin/requests` holds what organisations and people ask for, and what ends soon.

Migration `0015_organisations.sql` adds the tables and seeds the internal
LifeSmart organisation. Apply it with the other migrations before using this.
Suite apps still enforce their own doors until each one is taught to read
`principal`, `org_id` and `entitlements`. See `docs/adr/0002-organisations.md`.

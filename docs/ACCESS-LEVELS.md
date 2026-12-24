# LifeSmart access levels

Ordered bundles of SSO permissions for LifeSmart staff. Higher levels inherit
everything below. **Owner** holds every permission, including ones added later
(wildcard `*` in the OIDC `permissions` claim).

```
Owner > Admin > Leadership > Staff > Intern > Viewer
```

| Level          | What they can do                                                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**      | Everything, including future catalogue keys. Only Owners can grant or revoke Owner. Always-owner emails cannot be demoted or disabled.               |
| **Admin**      | Every _current_ catalogue key (roles, API keys, disable users, billing, analytics). Maps to the legacy `user.role = admin` flag. Cannot grant Owner. |
| **Leadership** | Ops across apps (billing, exports, school linking, disable users, analytics). No role catalogue or API keys.                                         |
| **Staff**      | Invite people, run sessions, view league and app/suite analytics. Default for new `@lifesmartfinance.com` sign-ups.                                  |
| **Intern**     | Run sessions, view staff/league and suite analytics. No accounts admin.                                                                              |
| **Viewer**     | Suite analytics dashboard only (`analytics.view`).                                                                                                   |

Existing role names keep working: they _are_ the access levels. Custom roles still
exist as optional extras on top of a person's level. Per-person grants and denials
(`permission_override`) still apply; **deny wins**, except always-owners ignore denials.

## Always owners

Built-in list (single source of truth in `@lifesmart-financial-literacy/permissions`):

- `humzab1711@hotmail.com`
- `ali@lifesmartfinance.com`

These emails resolve to **Owner with every permission whatever the DB says**.
On sign-up or sign-in, `applyAccessDefaults` assigns the Owner role if missing.
They cannot be demoted or disabled through `/admin` (aligned with the disable/enable
protected-admin guard). Optional env `ALWAYS_OWNER_EMAILS` (comma-separated) can
add more addresses.

`PROTECTED_ADMIN_EMAILS` is an alias of the same list for older call sites.

## Domain default

New `@lifesmartfinance.com` accounts with no invite roles get **Staff**.

## Admin UI

`/admin` → user sheet:

- One **Access level** dropdown (with a short summary of each level)
- Permission matrix by app (read-only view of effective grants)
- Optional custom roles and per-user grant/deny overrides
- **Owner** badge on owners
- You can only assign levels **below** your own; only an Owner can make Owners

### Working in the console

- Powerful changes (access levels, two-step resets, viewing as someone, exports, app secrets, API
  keys) ask you to confirm it is you if you last did so more than ten minutes ago.
- Opening `/admin` after an hour away asks the same.
- **View as** shows the portal exactly as that person sees it. It is read only, needs a reason, ends
  by itself, and every page opened is in the audit log. Only an Owner can view an admin or an Owner.
- Owners get an email when someone is made, or stops being, an Admin or an Owner.
- A leaving date on a person closes their account on that day and removes their access levels and
  organisations. The last Owner is never closed this way.
- Maintenance mode (`/admin/notices`) stops everyone except staff from signing in.

## OIDC claim

When the client requests `profile` or `permissions`, the `permissions` claim is the
effective catalogue keys. For Owners it is `["*", …every current key]` so consumers
that only check concrete keys keep working, and ones that understand `*` cover
future keys. Use `hasPermission` / `hasKey` from `@lifesmart-financial-literacy/permissions`.

## Analytics dashboard

The analytics Worker recomputes `allowed` from the stored permissions claim on every
request (wildcard aware). The claim is refreshed from accounts userinfo within
**5 minutes**, so a grant or revoke is not stuck behind an 8-hour session cookie.

## CLI

From the repo root (or `apps/accounts`):

```sh
npm run access -- list --env staging --database-url-file <f>
npm run access -- explain --env production --email colleague@lifesmartfinance.com --database-url-file <f>
npm run access -- set --env production --email colleague@lifesmartfinance.com --level leadership --yes --database-url-file <f>
```

## Migration / deploy

1. Deploy **accounts from current `main` first** (so 0006–0009 are live), then apply
   migrations in order:
   - `0010_users_disable.sql`
   - `0011_access_levels.sql`
   - `0012_onboarding.sql` (staff onboarding settings; after access levels)
   - later additive keys such as `0016_cafe_sessions_host.sql` (Intern and above
     get `cafe.sessions.host`)
2. Deploy the accounts Worker, then the analytics Worker (session recompute).
   `ensureSystemRoles` now re-syncs every system level (not only Admin/Owner) to
   the catalogue on sign-in / seed, so new Intern keys land without a one-off
   migration once the Worker is live.
3. Do not merge or run production migrations from the PR itself - Humza runs them
   (agents may apply an additive `role_permission` upsert when Humza asks for a
   live grant).

See also `docs/accounts-access.md` and `packages/permissions/README.md`.

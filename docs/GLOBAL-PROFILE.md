# Global staff profile

LifeSmart staff have one profile, owned by **accounts.lifesmartfinance.com**
(the OIDC provider with EdDSA-signed ID tokens). Downstream apps should read
it, not invent a second staff directory.

Pupils and guests are **out of scope**. They stay in each app's own user store
(Buzzer classroom codes, Financial Quiz access codes, and so on). Only people
with a LifeSmart accounts login (staff) have this profile.

Permission checks use the access-levels catalogue (`accounts.users.staff`, with
Owner wildcard `*` via `hasKey`).

## What lives in accounts

| Field                      | Storage                                                           | OIDC / API                               |
| -------------------------- | ----------------------------------------------------------------- | ---------------------------------------- |
| Display name               | `user.name`                                                       | `name`, `lifesmart_profile.display_name` |
| Photo / avatar             | `user.image` (URL, optional R2 upload, or generated initials SVG) | `picture`                                |
| Job title / role           | `user.job_title`                                                  | `job_title`, claim                       |
| Employee type              | `user.employee_type`                                              | `employee_type`, claim                   |
| Organisation or school     | `user.organisation` (free text)                                   | claim                                    |
| Timezone                   | `user.timezone`                                                   | `zoneinfo`, claim                        |
| Theme preference           | `user.theme_preference`                                           | claim                                    |
| Email notification opt-ins | `notify_email_product`, `notify_email_security`                   | claim                                    |
| Reminder and weekly emails | `notify_email_invites`, `notify_email_weekly`                     | Accounts only                            |

Migration: `apps/accounts/migrations/0013_global_staff_profile.sql`.

Migration numbering (do not renumber lightly):

- `0010` = PR #55 (disable/enable)
- `0011` = PR #58 (access levels; file `0011_access_levels.sql`)
- `0012` = PR #59 (onboarding; file may still be named `0011_onboarding.sql` on main until renumbered)
- `0013` = this profile migration

This PR builds on the access-levels permission model (`accounts.users.staff`,
Owner wildcard via `hasKey`). Prefer latest `main` when it already includes
#55+#58+#59; otherwise stack on `cursor/disable-enable-accounts-2abf` (which
carries #58).

## Edit UI

- Staff: [https://accounts.lifesmartfinance.com/profile](https://accounts.lifesmartfinance.com/profile)
- Admins with `accounts.users.staff`: `/profile?user=<id>` or Admin → user →
  **Edit full profile**

UI matches the existing accounts HTML/CSS (shadcn vocabulary, Magic UI /
Motion-style page enter and micro-interactions). Accounts stays
server-rendered; it is not a React SPA.

## APIs and claims

- `GET /api/profile/me` - session cookie **or** `Authorization: Bearer <access_token>`
- `PATCH /api/profile/me` - same (CSRF origin check for cookie; bearer allowed)
- `POST /api/profile/avatar` - raw image body when R2 (`PROFILE_AVATARS`) is bound
- `GET|PATCH /api/admin/users/:id/profile` - requires `accounts.users.staff`
- OIDC `profile` scope: standard `name`, `picture`, `zoneinfo` plus nested
  `lifesmart_profile` on ID token and userinfo

## Shared package

`@lifesmart-financial-literacy/profile-client` is dependency-free:

```ts
import { fetchProfile, renderProfileChip } from "@lifesmart-financial-literacy/profile-client";

const profile = await fetchProfile({
  kind: "userinfo",
  accessToken,
  userinfoUrl: `${issuer}/oauth2/userinfo`,
});
```

## Per-app adoption (do not change those repos from this PR)

### Apps on accounts SSO (OIDC)

| App                       | Pattern                                    | Recommended                                                                                                                                                 |
| ------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Buzzer**                | OIDC client on `lifesmart.live`            | After token exchange, read `lifesmart_profile` from ID token or userinfo. Cache on the staff session. Use `profile-client` for the avatar chip in staff UI. |
| **networth-tool**         | Better Auth `genericOAuth` → accounts      | Map claim into the local session / user row on login and refresh. Prefer claim over a second profile form.                                                  |
| **dashboard / analytics** | Cookie or OIDC on `*.lifesmartfinance.com` | Cookie apps: `fetchProfile({ kind: "session" })`. OIDC apps: userinfo as above.                                                                             |

### Apps with their own user stores

| App                     | Store                      | Recommended sync                                                                                                                                                                                                                                                    |
| ----------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Home**                | Firebase Auth + Firestore  | Keep Firebase Auth for pupils / home users. For **staff** who also use accounts SSO (custom-token bridge), on bridge sign-in copy `name` / `picture` / `lifesmart_profile` into the staff Firestore doc (or a `lifesmartProfile` map). Do not overwrite pupil docs. |
| **Financial Quiz (FQ)** | Firebase + access codes    | Same as Home for staff admins who SSO. Leave access-code pupil accounts untouched.                                                                                                                                                                                  |
| **SPZero**              | Partner Neon + Better Auth | On LifeSmart SSO login, upsert `display_name`, `avatar_url`, `timezone` from the claim into the partner user row. Keep partner-only users local.                                                                                                                    |

Suggested sync rule for every app with a local staff row:

1. On SSO login (and optionally on token refresh), read `lifesmart_profile`.
2. Upsert local display fields from the claim (accounts is source of truth).
3. Never push local edits back unless the app explicitly deep-links to
   accounts `/profile` for editing.

## Onboarding checklist hook

The first-login checklist includes a **Complete your profile** step
(`onboarding_progress.profile_done`). On every successful profile save that
includes a display name, the accounts Worker calls
`markOnboardingProfileDone` (or you can set it with
`POST /api/me/onboarding { profileDone: true }`).

## Deploy steps (do not run from the profile PR)

1. Apply `apps/accounts/migrations/0013_global_staff_profile.sql` after
   `0010` (#55), `0011` (#58 access levels), and onboarding (#59, treat as
   `0012` even if the file is still named `0011_onboarding.sql`).
2. Deploy the accounts Worker.
3. Optional: bind R2 `PROFILE_AVATARS` and set `PROFILE_AVATARS_PUBLIC_BASE`
   for avatar uploads; otherwise photo URL + initials avatar still work.
4. Publish `@lifesmart-financial-literacy/profile-client` when releasing packages.
5. Adopt in each app repo separately (see table above). Do not change those
   repos from the platform profile PR.

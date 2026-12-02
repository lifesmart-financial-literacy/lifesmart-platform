-- Global staff profile fields on accounts (LifeSmart suite).
-- Idempotent.
--
-- Migration numbering (do not renumber lightly):
--   0010 = PR #55 (disable/enable)
--   0011 = PR #58 (access levels; also present as 0011_access_levels.sql on main)
--   0012 = PR #59 (onboarding; file may still be named 0011_onboarding.sql until renumbered)
--   0013 = this profile migration
--
-- Built on the access-levels permission model (accounts.users.staff, Owner wildcard).
-- Base branch note: prefer latest main when it already includes #55+#58+#59; otherwise
-- stack on cursor/disable-enable-accounts-2abf (which carries #58).
-- Do NOT apply from this PR; Humza runs it after merge (after 0010/0011/0012 as needed).
-- Staff accounts only: pupils and guests are not LifeSmart accounts users.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "pronouns" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "organisation" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "timezone" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "theme_preference" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "notify_email_product" boolean NOT NULL DEFAULT true;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "notify_email_security" boolean NOT NULL DEFAULT true;

-- Prefer R2 when PROFILE_AVATARS is bound; otherwise user.image may hold a URL
-- or a generated initials data-URL. job_title / employee_type / name / image
-- already exist (0001 / 0004).

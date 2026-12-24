-- Tiered access levels: Owner > Admin > Leadership > Staff > Intern > Viewer.
-- Seeds Owner + Viewer, keeps Admin synced to every current catalogue key
-- (including analytics.view, api_keys.manage, accounts.users.disable), and
-- assigns Owner to always-owner emails when those accounts already exist.
-- Ali (ali@lifesmartfinance.com) is applied on first sign-up via applyAccessDefaults
-- if the row is not here yet. Idempotent. Apply after 0010_users_disable.sql.

-- Owner: super-admin. Permissions rows are mirrored for inspection; runtime
-- treats the owner role (and ALWAYS_OWNER_EMAILS) as every permission including future ones.
INSERT INTO "role" ("id", "name", "description", "is_system")
VALUES (
  'owner',
  'Owner',
  'Super-admin. Every permission, including ones added later. Can grant Owner.',
  true
)
ON CONFLICT ("id") DO UPDATE
SET "name" = EXCLUDED."name",
    "description" = EXCLUDED."description",
    "is_system" = true,
    "updated_at" = now();

INSERT INTO "role" ("id", "name", "description", "is_system")
VALUES (
  'viewer',
  'Viewer',
  'Read-only suite analytics. No accounts or app admin tools.',
  true
)
ON CONFLICT ("id") DO UPDATE
SET "name" = EXCLUDED."name",
    "description" = EXCLUDED."description",
    "is_system" = true,
    "updated_at" = now();

-- Refresh Admin / Owner / Leadership / Staff / Intern / Viewer descriptions.
UPDATE "role" SET "name" = 'Admin', "description" = 'Full access to every current permission. Maps to the legacy admin flag. Cannot grant Owner.', "updated_at" = now() WHERE "id" = 'admin';
UPDATE "role" SET "description" = 'Operational access across apps, including billing, exports and school linking. Cannot edit the role catalogue or API keys.', "updated_at" = now() WHERE "id" = 'leadership';
UPDATE "role" SET "description" = 'Day-to-day work: invite people, run sessions, view league and app analytics. No billing, exports, school linking or staff admin.', "updated_at" = now() WHERE "id" = 'staff';
UPDATE "role" SET "description" = 'Limited: run sessions and view staff/league plus suite analytics. No accounts admin.', "updated_at" = now() WHERE "id" = 'intern';

-- Viewer default: suite analytics only.
INSERT INTO "role_permission" ("role_id", "permission")
VALUES ('viewer', 'analytics.view')
ON CONFLICT DO NOTHING;

-- Ensure Intern/Staff inherit analytics.view (Viewer is below them).
INSERT INTO "role_permission" ("role_id", "permission")
SELECT "id", 'analytics.view' FROM "role" WHERE "id" IN ('intern', 'staff', 'leadership', 'admin', 'owner')
ON CONFLICT DO NOTHING;

-- Admin + Owner: every catalogue key currently known (additive upserts).
-- New keys added later are synced by ensureSystemRoles on Worker start.
INSERT INTO "role_permission" ("role_id", "permission")
SELECT r.id, p.permission
FROM (VALUES
  ('accounts.users.view'),
  ('accounts.users.disable'),
  ('accounts.users.staff'),
  ('accounts.users.roles'),
  ('accounts.invites.view'),
  ('accounts.invites.send'),
  ('accounts.invites.revoke'),
  ('accounts.domains.manage'),
  ('accounts.audit.view'),
  ('accounts.email_log.view'),
  ('accounts.email_log.refresh'),
  ('accounts.roles.manage'),
  ('accounts.onboarding.manage'),
  ('api_keys.manage'),
  ('buzzer.sessions.run'),
  ('buzzer.staff.view'),
  ('buzzer.staff.manage'),
  ('buzzer.access.manage'),
  ('buzzer.schools.link'),
  ('buzzer.schools.manage'),
  ('buzzer.league.view'),
  ('buzzer.league.manage'),
  ('buzzer.billing.manage'),
  ('buzzer.data.export'),
  ('buzzer.analytics.view'),
  ('buzzer.accounts.roles'),
  ('fq.admin'),
  ('fq.accounts.manage'),
  ('fq.organisations.manage'),
  ('fq.invites.send'),
  ('fq.billing.manage'),
  ('fq.analytics.view'),
  ('analytics.view'),
  ('wrapped.view_all'),
  ('networth.admin'),
  ('networth.billing.manage'),
  ('spzero.admin'),
  ('home.admin')
) AS p(permission)
-- Join the real table: on a new database Admin does not exist until ensureSystemRoles seeds it.
JOIN "role" r ON r.id IN ('admin', 'owner')
ON CONFLICT DO NOTHING;

-- Drop the old manage key if anything still carries it after 0010.
DELETE FROM "role_permission" WHERE "permission" = 'accounts.users.manage';
DELETE FROM "permission_override" WHERE "permission" = 'accounts.users.manage';

-- Assign Owner to always-owner emails when the account already exists.
-- safe if the user row is missing (Ali may not have signed up yet).
INSERT INTO "user_role" ("user_id", "role_id")
SELECT u.id, 'owner'
FROM "user" u
WHERE lower(u.email) IN ('humzab1711@hotmail.com', 'ali@lifesmartfinance.com')
ON CONFLICT DO NOTHING;

-- Keep the legacy admin flag in sync for those owners.
UPDATE "user"
SET role = 'admin'
WHERE lower(email) IN ('humzab1711@hotmail.com', 'ali@lifesmartfinance.com');

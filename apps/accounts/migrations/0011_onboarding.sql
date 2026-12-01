-- Staff onboarding: global toggles, checklist progress, invite reminders.
-- Idempotent. Collision note: PR #55 uses 0010_users_disable.sql; this is 0011.
-- If an access-levels PR also claims 0011, renumber before merge.
-- Do NOT apply from this PR; Humza runs it after merge (after 0009/0010 as needed).

-- Global onboarding settings (single row).
CREATE TABLE IF NOT EXISTS "onboarding_settings" (
  "id" text PRIMARY KEY DEFAULT 'default',
  "welcome_email" boolean NOT NULL DEFAULT true,
  "checklist" boolean NOT NULL DEFAULT true,
  "apps_directory" boolean NOT NULL DEFAULT true,
  "admin_notification" boolean NOT NULL DEFAULT true,
  "invite_reminders" boolean NOT NULL DEFAULT true,
  "invite_expiry" boolean NOT NULL DEFAULT true,
  "invite_expiry_days" integer NOT NULL DEFAULT 7,
  "resource_links" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "reminders_last_sweep_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" text
);

INSERT INTO "onboarding_settings" ("id")
VALUES ('default')
ON CONFLICT ("id") DO NOTHING;

-- Seed a couple of helpful resource links when the row is empty.
UPDATE "onboarding_settings"
SET "resource_links" = '[
  {"label":"Staff handbook","url":"https://lifesmartfinance.com"},
  {"label":"Safeguarding policy","url":"https://lifesmartfinance.com/privacy"}
]'::jsonb
WHERE "id" = 'default'
  AND ("resource_links" IS NULL OR "resource_links" = '[]'::jsonb);

-- Per-user first-login checklist progress.
CREATE TABLE IF NOT EXISTS "onboarding_progress" (
  "user_id" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "profile_done" boolean NOT NULL DEFAULT false,
  "security_done" boolean NOT NULL DEFAULT false,
  "apps_done" boolean NOT NULL DEFAULT false,
  "dismissed_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE "invite" ADD COLUMN IF NOT EXISTS "last_reminded_at" timestamptz;

-- Admin-only permission to manage onboarding toggles.
INSERT INTO "role_permission" ("role_id", "permission")
SELECT "id", 'accounts.onboarding.manage' FROM "role" WHERE "id" = 'admin'
ON CONFLICT DO NOTHING;

DELETE FROM "role_permission"
WHERE "role_id" IN ('leadership', 'staff', 'intern')
  AND "permission" = 'accounts.onboarding.manage';

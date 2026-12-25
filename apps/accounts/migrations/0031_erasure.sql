-- How long the account of somebody who has left is kept. Empty means until a person deletes it.
ALTER TABLE "log_settings" ADD COLUMN IF NOT EXISTS "closed_account_days" integer;

-- Used every night to find rows whose time is up.
CREATE INDEX IF NOT EXISTS "security_event_created_idx" ON "security_event" ("created_at");
CREATE INDEX IF NOT EXISTS "invite_expires_idx" ON "invite" ("expires_at");

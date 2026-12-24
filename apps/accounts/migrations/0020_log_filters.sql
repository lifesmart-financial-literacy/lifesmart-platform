-- Audit and email log filters, request ids, and retention (ENG-37).
-- Idempotent: safe to re-run.

ALTER TABLE "audit_log" ADD COLUMN IF NOT EXISTS "request_id" text;
CREATE INDEX IF NOT EXISTS "audit_log_action_idx" ON "audit_log" ("action", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "audit_log_target_idx" ON "audit_log" ("target", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "email_log_status_idx" ON "email_log" ("status", "sent_at" DESC);

CREATE TABLE IF NOT EXISTS "log_settings" (
  "id" text PRIMARY KEY,
  "audit_retention_days" integer NOT NULL DEFAULT 365,
  "email_retention_days" integer NOT NULL DEFAULT 180,
  "last_purged_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" text
);
INSERT INTO "log_settings" ("id") VALUES ('default') ON CONFLICT DO NOTHING;

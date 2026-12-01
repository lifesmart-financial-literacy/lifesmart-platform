-- Email delivery log (Resend) and staff profile fields, kept separate from user.role.
-- Idempotent like the others: safe to re-run.

-- Outbound email from this Worker (invites, verification, password reset, and so on).
-- Only Resend ids, status and metadata are stored, never the body or invite link.
CREATE TABLE IF NOT EXISTS "email_log" (
  "id" text PRIMARY KEY,
  "to_email" text NOT NULL,
  "from_email" text,
  "subject" text NOT NULL,
  "template" text NOT NULL,
  "resend_id" text UNIQUE,
  "message_id" text,
  "status" text NOT NULL,
  "error" text,
  "meta" jsonb,
  "sent_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "email_log_sent_idx" ON "email_log" ("sent_at");
CREATE INDEX IF NOT EXISTS "email_log_to_idx" ON "email_log" ("to_email");

-- Staff profile (job title + employee type). Not a permission; user.role stays admin/user.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "job_title" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "employee_type" text;
-- Copied onto the user when they accept the invite.
ALTER TABLE "invite" ADD COLUMN IF NOT EXISTS "job_title" text;
ALTER TABLE "invite" ADD COLUMN IF NOT EXISTS "employee_type" text;

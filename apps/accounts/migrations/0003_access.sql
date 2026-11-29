-- Restricted sign-up, invites, admin and audit (accounts admin area).
-- Idempotent like the others: safe to re-run.

-- Better Auth admin plugin fields: role ("user" | "admin") and disabled ("banned") accounts.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "role" text DEFAULT 'user';
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "banned" boolean DEFAULT false;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "ban_reason" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "ban_expires" timestamptz;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "impersonated_by" text;

-- Invitations. Only a SHA-256 hash of the link token is stored.
CREATE TABLE IF NOT EXISTS "invite" (
  "id" text PRIMARY KEY,
  "email" text NOT NULL,
  "name" text,
  "token_hash" text NOT NULL UNIQUE,
  "invited_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "sent_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "accepted_at" timestamptz,
  "accepted_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "revoked_at" timestamptz
);
CREATE INDEX IF NOT EXISTS "invite_email_idx" ON "invite" ("email");

-- Email domains anyone may sign up with (empty by default = invite only).
CREATE TABLE IF NOT EXISTS "allowed_domain" (
  "domain" text PRIMARY KEY,
  "note" text,
  "created_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

-- Who did what in the admin area (and the CLI). Also feeds the admin rate limit.
CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" text PRIMARY KEY,
  "actor_id" text,
  "actor_email" text,
  "action" text NOT NULL,
  "target" text,
  "detail" jsonb,
  "ip" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "audit_log_created_idx" ON "audit_log" ("created_at");
CREATE INDEX IF NOT EXISTS "audit_log_actor_idx" ON "audit_log" ("actor_id", "created_at");

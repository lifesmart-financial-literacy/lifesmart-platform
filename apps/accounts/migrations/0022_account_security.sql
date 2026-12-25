-- Account area: activity timeline, identity re-checks, reversible email changes, recovery,
-- device names and display settings.

CREATE TABLE "security_event" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "detail" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "device" text,
  "location" text,
  "session_id" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "security_event_user_idx" ON "security_event" ("user_id", "created_at" DESC);
CREATE INDEX "security_event_created_idx" ON "security_event" ("created_at");

CREATE TABLE "user_setting" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "text_size" text NOT NULL DEFAULT 'normal',
  "contrast" text NOT NULL DEFAULT 'normal',
  "motion" text NOT NULL DEFAULT 'system',
  "language" text NOT NULL DEFAULT 'en-GB',
  "activity_seen_at" timestamptz,
  "setup_finished_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
-- People who already have an account are not sent through first-run setup.
INSERT INTO "user_setting" ("user_id", "activity_seen_at", "setup_finished_at")
  SELECT "id", now(), now() FROM "user";

-- When a session last proved who is using it, beyond simply being signed in.
CREATE TABLE "step_up" (
  "session_id" text PRIMARY KEY REFERENCES "session" ("id") ON DELETE CASCADE,
  "method" text NOT NULL,
  "at" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "step_up_challenge" (
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "value" text NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "expires_at" timestamptz NOT NULL,
  PRIMARY KEY ("user_id", "kind")
);

ALTER TABLE "session" ADD COLUMN "device_name" text;
ALTER TABLE "passkey" ADD COLUMN "last_used_at" timestamptz;

-- Tokens are stored as SHA-256 hashes, like invitations.
CREATE TABLE "email_change" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "old_email" text NOT NULL,
  "new_email" text NOT NULL,
  "confirm_hash" text NOT NULL UNIQUE,
  "cancel_hash" text NOT NULL UNIQUE,
  "status" text NOT NULL DEFAULT 'pending',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "completed_at" timestamptz
);
CREATE INDEX "email_change_user_idx" ON "email_change" ("user_id", "created_at" DESC);

CREATE TABLE "recovery_contact" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "recovery_request" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'unconfirmed',
  "token_hash" text NOT NULL UNIQUE,
  "cancel_hash" text NOT NULL UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "ready_at" timestamptz,
  "expires_at" timestamptz NOT NULL,
  "notified_at" timestamptz
);
CREATE INDEX "recovery_request_user_idx" ON "recovery_request" ("user_id", "created_at" DESC);

CREATE TABLE "support_request" (
  "id" text PRIMARY KEY,
  "user_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "email" text NOT NULL,
  "topic" text NOT NULL,
  "message" text NOT NULL,
  "context" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" text NOT NULL DEFAULT 'open',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "closed_at" timestamptz,
  "closed_by" text
);
CREATE INDEX "support_request_status_idx" ON "support_request" ("status", "created_at" DESC);

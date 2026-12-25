-- Scheduled job ledger, durable rate limit counters and retention for short-lived rows.

CREATE TABLE "job_state" (
  "name" text PRIMARY KEY,
  "locked_until" timestamptz NOT NULL,
  "last_started_at" timestamptz NOT NULL,
  "last_ok_at" timestamptz,
  "last_finished_at" timestamptz,
  "last_error" text
);

CREATE TABLE "job_run" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "started_at" timestamptz NOT NULL,
  "finished_at" timestamptz NOT NULL DEFAULT now(),
  "ok" boolean NOT NULL,
  "detail" jsonb,
  "error" text
);
CREATE INDEX "job_run_finished_idx" ON "job_run" ("finished_at" DESC);

-- Keys are hashed (an IP address or an email is never stored here). "max" is kept on the row so
-- the number of blocked requests can be read back.
CREATE TABLE "rate_counter" (
  "scope" text NOT NULL,
  "key_hash" text NOT NULL,
  "window_start" timestamptz NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "count" integer NOT NULL DEFAULT 1,
  "max" integer NOT NULL,
  PRIMARY KEY ("scope", "key_hash", "window_start")
);
CREATE INDEX "rate_counter_expires_idx" ON "rate_counter" ("expires_at");

-- Null means keep. Analytics events carry no personal data, so they stay until an admin decides.
ALTER TABLE "log_settings" ADD COLUMN "analytics_retention_days" integer;
ALTER TABLE "log_settings" ADD COLUMN "session_retention_days" integer NOT NULL DEFAULT 30;
ALTER TABLE "log_settings" ADD COLUMN "token_retention_days" integer NOT NULL DEFAULT 7;
CREATE INDEX "session_expires_idx" ON "session" ("expires_at");
CREATE INDEX "verification_expires_idx" ON "verification" ("expires_at");

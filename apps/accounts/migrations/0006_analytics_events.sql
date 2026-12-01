-- First-party product analytics for accounts (login, sign_up, sso_authorize, permission_denied).
-- Counts only: no user ids, emails or free text. Idempotent: safe to re-run.
-- NOT applied by this PR; run with DATABASE_URL=... npm run db:migrate when ready.

CREATE TABLE IF NOT EXISTS "analytics_event" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "params" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "path" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "analytics_event_created_idx" ON "analytics_event" ("created_at");
CREATE INDEX IF NOT EXISTS "analytics_event_name_created_idx" ON "analytics_event" ("name", "created_at");

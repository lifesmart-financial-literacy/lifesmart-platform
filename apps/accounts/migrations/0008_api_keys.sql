-- Central API key registry for every LifeSmart app's Analytics API (and future scopes).
-- Plaintext keys are never stored: only a prefix for display and a SHA-256 hash for verify.
-- Idempotent: safe to re-run. Do NOT apply from this PR; Humza runs it after merge.

CREATE TABLE IF NOT EXISTS "api_keys" (
  "id" text PRIMARY KEY,
  "app" text NOT NULL,
  "label" text NOT NULL DEFAULT '',
  "scopes" text[] NOT NULL DEFAULT ARRAY['analytics:read']::text[],
  "key_prefix" text NOT NULL,
  "key_hash" text NOT NULL,
  "created_by" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "last_used_at" timestamptz,
  "expires_at" timestamptz,
  "revoked_at" timestamptz,
  "replaced_by" text,
  "replaces" text
);

CREATE UNIQUE INDEX IF NOT EXISTS "api_keys_hash_uidx" ON "api_keys" ("key_hash");
CREATE INDEX IF NOT EXISTS "api_keys_app_idx" ON "api_keys" ("app");
CREATE INDEX IF NOT EXISTS "api_keys_prefix_idx" ON "api_keys" ("key_prefix");
CREATE INDEX IF NOT EXISTS "api_keys_active_idx" ON "api_keys" ("app") WHERE "revoked_at" IS NULL;

CREATE TABLE IF NOT EXISTS "key_audit" (
  "id" text PRIMARY KEY,
  "key_id" text,
  "app" text NOT NULL,
  "action" text NOT NULL,
  "actor" text,
  "detail" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "key_audit_app_idx" ON "key_audit" ("app", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "key_audit_key_idx" ON "key_audit" ("key_id", "created_at" DESC);

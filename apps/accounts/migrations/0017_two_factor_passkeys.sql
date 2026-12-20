-- Two-step sign-in (TOTP + backup codes), passkeys, and the admin enforcement policy (ENG-35).
-- Idempotent. Do NOT apply from the PR; the staging deploy runs it, production runs it
-- from the production deploy workflow (migrate: true). Nothing here deletes or rewrites data.

-- Better Auth twoFactor plugin: flag on the user, plus one row per user holding the
-- TOTP secret and the hashed/encrypted backup codes (never returned by the API).
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean DEFAULT false;

CREATE TABLE IF NOT EXISTS "two_factor" (
  "id" text PRIMARY KEY,
  "secret" text NOT NULL,
  "backup_codes" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "verified" boolean DEFAULT true,
  "failed_verification_count" integer DEFAULT 0,
  "locked_until" timestamptz
);
CREATE INDEX IF NOT EXISTS "two_factor_secret_idx" ON "two_factor" ("secret");
CREATE INDEX IF NOT EXISTS "two_factor_user_id_idx" ON "two_factor" ("user_id");

-- Better Auth passkey plugin (WebAuthn credentials).
CREATE TABLE IF NOT EXISTS "passkey" (
  "id" text PRIMARY KEY,
  "name" text,
  "public_key" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "credential_id" text NOT NULL,
  "counter" integer NOT NULL,
  "device_type" text NOT NULL,
  "backed_up" boolean NOT NULL,
  "transports" text,
  "created_at" timestamptz,
  "aaguid" text
);
CREATE INDEX IF NOT EXISTS "passkey_user_id_idx" ON "passkey" ("user_id");
CREATE INDEX IF NOT EXISTS "passkey_credential_id_idx" ON "passkey" ("credential_id");

-- When the strong sign-in requirement first applied to someone. The 14 day grace period
-- counts from this moment (written the first time the policy sees them without a factor).
CREATE TABLE IF NOT EXISTS "mfa_grace" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "started_at" timestamptz NOT NULL DEFAULT now()
);

-- How each session was authenticated (amr values), so downstream apps can see strong auth.
CREATE TABLE IF NOT EXISTS "session_auth" (
  "session_id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "amr" text[] NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "session_auth_user_idx" ON "session_auth" ("user_id", "created_at" DESC);

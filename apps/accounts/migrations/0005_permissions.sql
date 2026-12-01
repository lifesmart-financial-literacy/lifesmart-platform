-- Custom roles, role membership, invite roles, and per-person permission overrides.
-- Idempotent: safe to re-run. Does not change user.role (legacy admin/user flag).

CREATE TABLE IF NOT EXISTS "role" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL UNIQUE,
  "description" text,
  "is_system" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "role_permission" (
  "role_id" text NOT NULL REFERENCES "role"("id") ON DELETE CASCADE,
  "permission" text NOT NULL,
  PRIMARY KEY ("role_id", "permission")
);

CREATE TABLE IF NOT EXISTS "user_role" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "role_id" text NOT NULL REFERENCES "role"("id") ON DELETE CASCADE,
  PRIMARY KEY ("user_id", "role_id")
);
CREATE INDEX IF NOT EXISTS "user_role_role_idx" ON "user_role" ("role_id");

CREATE TABLE IF NOT EXISTS "invite_role" (
  "invite_id" text NOT NULL REFERENCES "invite"("id") ON DELETE CASCADE,
  "role_id" text NOT NULL REFERENCES "role"("id") ON DELETE CASCADE,
  PRIMARY KEY ("invite_id", "role_id")
);

CREATE TABLE IF NOT EXISTS "permission_override" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "permission" text NOT NULL,
  "effect" text NOT NULL,
  "reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("user_id", "permission")
);
CREATE INDEX IF NOT EXISTS "permission_override_user_idx" ON "permission_override" ("user_id");

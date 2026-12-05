-- Organisations beside the staff access ladder.
-- Employees stay on user.principal = 'employee' and the existing roles.
-- Schools and businesses are rows here; their people are principal = 'external'.
-- Idempotent. Do not apply from a pull request; Humza runs it after merge.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "principal" text NOT NULL DEFAULT 'employee';
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS user_principal_check;
ALTER TABLE "user" ADD CONSTRAINT user_principal_check CHECK ("principal" IN ('employee', 'external'));

ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "active_organisation_id" text;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "support_session_id" text;

ALTER TABLE "invite" ADD COLUMN IF NOT EXISTS "organisation_id" text;
ALTER TABLE "invite" ADD COLUMN IF NOT EXISTS "org_role" text;
ALTER TABLE "invite" ADD COLUMN IF NOT EXISTS "principal" text NOT NULL DEFAULT 'employee';
ALTER TABLE "invite" DROP CONSTRAINT IF EXISTS invite_principal_check;
ALTER TABLE "invite" ADD CONSTRAINT invite_principal_check CHECK ("principal" IN ('employee', 'external'));
ALTER TABLE "invite" DROP CONSTRAINT IF EXISTS invite_org_role_check;
ALTER TABLE "invite" ADD CONSTRAINT invite_org_role_check CHECK (
  "org_role" IS NULL OR "org_role" IN ('owner', 'admin', 'member')
);

CREATE TABLE IF NOT EXISTS "organisation" (
  "id" text PRIMARY KEY,
  "slug" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "parent_id" text,
  "signup_policy" text NOT NULL DEFAULT 'invite',
  "country" text,
  "notes" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organisation_kind_check CHECK ("kind" IN ('internal', 'school', 'trust', 'business', 'charity', 'partner')),
  CONSTRAINT organisation_status_check CHECK ("status" IN ('active', 'suspended')),
  CONSTRAINT organisation_signup_check CHECK ("signup_policy" IN ('invite', 'domain'))
);

ALTER TABLE "organisation" DROP CONSTRAINT IF EXISTS organisation_parent_fk;
ALTER TABLE "organisation"
  ADD CONSTRAINT organisation_parent_fk
  FOREIGN KEY ("parent_id") REFERENCES "organisation"("id") ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS "organisation_domain" (
  "domain" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation"("id") ON DELETE CASCADE,
  "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "organisation_domain_org_idx" ON "organisation_domain" ("organisation_id");

CREATE TABLE IF NOT EXISTS "organisation_member" (
  "organisation_id" text NOT NULL REFERENCES "organisation"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "created_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("organisation_id", "user_id"),
  CONSTRAINT organisation_member_role_check CHECK ("role" IN ('owner', 'admin', 'member'))
);

CREATE TABLE IF NOT EXISTS "organisation_entitlement" (
  "organisation_id" text NOT NULL REFERENCES "organisation"("id") ON DELETE CASCADE,
  "tool_id" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "seats" integer,
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("organisation_id", "tool_id"),
  CONSTRAINT organisation_entitlement_status_check CHECK ("status" IN ('active', 'trial', 'paused')),
  CONSTRAINT organisation_entitlement_seats_check CHECK ("seats" IS NULL OR "seats" >= 0)
);

CREATE TABLE IF NOT EXISTS "organisation_support_session" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "reason" text,
  "expires_at" timestamptz NOT NULL,
  "closed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "organisation_support_user_idx"
  ON "organisation_support_session" ("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "user_org_context" (
  "user_id" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "active_organisation_id" text REFERENCES "organisation"("id") ON DELETE SET NULL,
  "support_session_id" text REFERENCES "organisation_support_session"("id") ON DELETE SET NULL
);

ALTER TABLE "invite" DROP CONSTRAINT IF EXISTS invite_organisation_fk;
ALTER TABLE "invite"
  ADD CONSTRAINT invite_organisation_fk
  FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "invite_organisation_idx" ON "invite" ("organisation_id");

ALTER TABLE "session" DROP CONSTRAINT IF EXISTS session_active_org_fk;
ALTER TABLE "session"
  ADD CONSTRAINT session_active_org_fk
  FOREIGN KEY ("active_organisation_id") REFERENCES "organisation"("id") ON DELETE SET NULL;
ALTER TABLE "session" DROP CONSTRAINT IF EXISTS session_support_fk;
ALTER TABLE "session"
  ADD CONSTRAINT session_support_fk
  FOREIGN KEY ("support_session_id") REFERENCES "organisation_support_session"("id") ON DELETE SET NULL;

INSERT INTO "organisation" ("id", "slug", "name", "kind", "status", "signup_policy")
VALUES ('org_lifesmart', 'lifesmart', 'LifeSmart', 'internal', 'active', 'invite')
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "organisation_member" ("organisation_id", "user_id", "role")
SELECT 'org_lifesmart', u.id,
  CASE
    WHEN EXISTS (
      SELECT 1 FROM "user_role" ur WHERE ur.user_id = u.id AND ur.role_id = 'owner'
    ) THEN 'owner'
    WHEN u.role = 'admin' OR EXISTS (
      SELECT 1 FROM "user_role" ur WHERE ur.user_id = u.id AND ur.role_id = 'admin'
    ) THEN 'admin'
    ELSE 'member'
  END
FROM "user" u
WHERE COALESCE(u.principal, 'employee') = 'employee'
ON CONFLICT DO NOTHING;

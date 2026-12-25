-- The organisation portal: proven domains, groups, seats, requests, branding and security rules.

-- Several organisations may be part way through proving the same domain. Only one can hold it.
ALTER TABLE "organisation_domain"
  ADD COLUMN "token" text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  ADD COLUMN "verified_by" text CHECK ("verified_by" IN ('dns', 'staff')),
  ADD COLUMN "checked_at" timestamptz,
  ADD COLUMN "missed" integer NOT NULL DEFAULT 0;
-- Everything already here was added, and so vouched for, by LifeSmart.
UPDATE "organisation_domain" SET "verified_by" = 'staff' WHERE "verified_at" IS NOT NULL;
ALTER TABLE "organisation_domain" DROP CONSTRAINT "organisation_domain_pkey";
ALTER TABLE "organisation_domain" ADD PRIMARY KEY ("domain", "organisation_id");
CREATE UNIQUE INDEX "organisation_domain_verified_idx" ON "organisation_domain" ("domain")
  WHERE "verified_at" IS NOT NULL;

ALTER TABLE "organisation"
  ADD COLUMN "display_name" text,
  ADD COLUMN "brand_colour" text CHECK ("brand_colour" ~ '^#[0-9a-f]{6}$'),
  ADD COLUMN "logo_version" text,
  ADD COLUMN "reply_to" text,
  ADD COLUMN "contacts" jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN "account_manager_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  ADD COLUMN "security" jsonb NOT NULL DEFAULT '{}',
  -- What the trust this belongs to may do here.
  ADD COLUMN "trust_access" text NOT NULL DEFAULT 'view'
    CHECK ("trust_access" IN ('none', 'view', 'manage'));

CREATE TABLE "organisation_logo" (
  "organisation_id" text PRIMARY KEY REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "type" text NOT NULL CHECK ("type" IN ('image/png', 'image/jpeg', 'image/webp')),
  "data" text NOT NULL
);

ALTER TABLE "organisation_entitlement"
  ADD COLUMN "grace_days" integer NOT NULL DEFAULT 0 CHECK ("grace_days" BETWEEN 0 AND 90),
  -- Off: everyone in the organisation. On: its admins and whoever is in organisation_tool_access.
  ADD COLUMN "restricted" boolean NOT NULL DEFAULT false;

CREATE TABLE "organisation_group" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "parent_id" text REFERENCES "organisation_group" ("id") ON DELETE SET NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('department', 'team', 'class', 'year')),
  "name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "organisation_group_name_idx"
  ON "organisation_group" ("organisation_id", lower("name"));

-- Leaving the organisation leaves its groups too.
CREATE TABLE "organisation_group_member" (
  "group_id" text NOT NULL REFERENCES "organisation_group" ("id") ON DELETE CASCADE,
  "organisation_id" text NOT NULL,
  "user_id" text NOT NULL,
  "manager" boolean NOT NULL DEFAULT false,
  PRIMARY KEY ("group_id", "user_id"),
  FOREIGN KEY ("organisation_id", "user_id")
    REFERENCES "organisation_member" ("organisation_id", "user_id") ON DELETE CASCADE
);
CREATE INDEX "organisation_group_member_user_idx"
  ON "organisation_group_member" ("organisation_id", "user_id");

CREATE TABLE "organisation_tool_access" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL,
  "tool_id" text NOT NULL,
  "group_id" text REFERENCES "organisation_group" ("id") ON DELETE CASCADE,
  "user_id" text,
  FOREIGN KEY ("organisation_id", "tool_id")
    REFERENCES "organisation_entitlement" ("organisation_id", "tool_id") ON DELETE CASCADE,
  FOREIGN KEY ("organisation_id", "user_id")
    REFERENCES "organisation_member" ("organisation_id", "user_id") ON DELETE CASCADE,
  CHECK (("group_id" IS NULL) <> ("user_id" IS NULL)),
  UNIQUE NULLS NOT DISTINCT ("organisation_id", "tool_id", "group_id", "user_id")
);

-- Someone asking for a tool they cannot open.
CREATE TABLE "access_request" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "organisation_id" text REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "app_id" text NOT NULL,
  "app_name" text NOT NULL,
  "tool_id" text,
  "reason" text,
  "status" text NOT NULL DEFAULT 'waiting' CHECK ("status" IN ('waiting', 'approved', 'denied')),
  "reply" text,
  "decided_by" text,
  "decided_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "access_request_waiting_idx" ON "access_request" ("user_id", "app_id")
  WHERE "status" = 'waiting';
CREATE INDEX "access_request_org_idx" ON "access_request" ("organisation_id", "created_at" DESC);

-- An organisation asking LifeSmart for more seats, another tool or more time.
CREATE TABLE "organisation_request" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('seats', 'tool', 'renewal')),
  "tool_id" text NOT NULL,
  "seats" integer CHECK ("seats" BETWEEN 1 AND 100000),
  "note" text,
  "status" text NOT NULL DEFAULT 'waiting' CHECK ("status" IN ('waiting', 'done', 'declined')),
  "reply" text,
  "created_by" text NOT NULL,
  "decided_by" text,
  "decided_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "organisation_request_waiting_idx"
  ON "organisation_request" ("organisation_id", "kind", "tool_id") WHERE "status" = 'waiting';

-- An organisation's own history. Entries name it in their detail.
CREATE INDEX "audit_log_organisation_idx"
  ON "audit_log" ((detail ->> 'organisationId'), "created_at" DESC)
  WHERE detail ->> 'organisationId' IS NOT NULL;

-- Who may open each tool, and so who is using its seats. A group also covers the groups in it.
CREATE VIEW "organisation_tool_user" AS
SELECT e."organisation_id", e."tool_id", m."user_id"
FROM "organisation_entitlement" e
JOIN "organisation_member" m ON m."organisation_id" = e."organisation_id"
WHERE NOT e."restricted" OR m."role" <> 'member' OR EXISTS (
  SELECT 1 FROM "organisation_tool_access" a
  WHERE a."organisation_id" = e."organisation_id" AND a."tool_id" = e."tool_id"
    AND (a."user_id" = m."user_id" OR EXISTS (
      SELECT 1 FROM "organisation_group_member" gm
      JOIN "organisation_group" g ON g."id" = gm."group_id"
      WHERE gm."user_id" = m."user_id" AND a."group_id" IN (g."id", g."parent_id")
    ))
);

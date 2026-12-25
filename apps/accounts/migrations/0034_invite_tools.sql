-- Inviting many people at once: a personal note and a length on each invitation, templates to
-- fill the form, and links that several people can use.
ALTER TABLE "invite" ADD COLUMN "message" text;
-- How long the link works, in days. Empty means the length set for everyone.
ALTER TABLE "invite" ADD COLUMN "valid_days" integer CHECK ("valid_days" BETWEEN 1 AND 90);

CREATE TABLE "invite_template" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  -- An organisation template carries an organisation role. A staff one carries an access level.
  "organisation_id" text REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "org_role" text CHECK ("org_role" IN ('owner', 'admin', 'member')),
  "access_level" text,
  "job_title" text,
  "employee_type" text,
  "message" text,
  "valid_days" integer CHECK ("valid_days" BETWEEN 1 AND 90),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "invite_template_name_idx" ON "invite_template" (lower("name"));

-- One link for a room full of people. It never makes an account by itself: it sends whoever types
-- their address an ordinary invitation, so the address is still proven. Members only.
CREATE TABLE "invite_link" (
  "id" text PRIMARY KEY,
  "token_hash" text NOT NULL UNIQUE,
  "label" text NOT NULL,
  "organisation_id" text NOT NULL REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "max_uses" integer NOT NULL CHECK ("max_uses" BETWEEN 1 AND 500),
  "uses" integer NOT NULL DEFAULT 0,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  -- Invitations go out in this person's name. Without them the link stops.
  "created_by" text REFERENCES "user" ("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CHECK ("uses" <= "max_uses")
);
CREATE INDEX "invite_link_organisation_idx" ON "invite_link" ("organisation_id");
CREATE INDEX "invite_link_created_by_idx" ON "invite_link" ("created_by");
CREATE INDEX "invite_template_organisation_idx" ON "invite_template" ("organisation_id");

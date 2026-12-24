-- An organisation's own sign-in (OpenID Connect or SAML), and the list of people it keeps in step
-- with LifeSmart (SCIM, Google Workspace, Microsoft 365, or a school information system).

CREATE TABLE "organisation_connection" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL UNIQUE REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('oidc', 'saml')),
  "enabled" boolean NOT NULL DEFAULT false,
  -- An unfinished connection only works for a few minutes after an admin presses "Try it".
  "test_until" timestamptz,
  "issuer" text NOT NULL,
  "config" jsonb NOT NULL DEFAULT '{}',
  -- Encrypted with BETTER_AUTH_SECRET. Never sent back to a browser.
  "secret" text,
  "created_by" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "last_ok_at" timestamptz,
  "last_error" text,
  "last_error_at" timestamptz
);

CREATE TABLE "organisation_directory" (
  "organisation_id" text PRIMARY KEY REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "source" text NOT NULL CHECK ("source" IN ('scim', 'google', 'microsoft', 'wonde')),
  -- Lists we fetch only change anything by themselves once an admin has checked the first one.
  "automatic" boolean NOT NULL DEFAULT false,
  "token_hash" text UNIQUE,
  "config" jsonb NOT NULL DEFAULT '{}',
  "secret" text,
  "created_by" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "last_sync_at" timestamptz,
  "last_error" text,
  "last_error_at" timestamptz
);

CREATE TABLE "directory_person" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation_directory" ("organisation_id") ON DELETE CASCADE,
  "external_id" text,
  "email" text NOT NULL,
  -- What the provider calls them, when that is not their email address.
  "user_name" text,
  "name" text,
  "active" boolean NOT NULL DEFAULT true,
  "user_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  -- They closed their account themselves, so a sync must not make them another.
  "closed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "directory_person_email_idx" ON "directory_person" ("organisation_id", lower("email"));
CREATE INDEX "directory_person_user_idx" ON "directory_person" ("user_id");
CREATE INDEX "directory_person_address_idx" ON "directory_person" (lower("email"));

CREATE TABLE "directory_group" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation_directory" ("organisation_id") ON DELETE CASCADE,
  "external_id" text,
  "name" text NOT NULL,
  -- What being in this group gives someone. Null: nothing beyond being a member.
  "role" text CHECK ("role" IN ('admin')),
  -- The LifeSmart group its people are kept in, if any.
  "group_id" text REFERENCES "organisation_group" ("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "directory_group_name_idx" ON "directory_group" ("organisation_id", lower("name"));

CREATE TABLE "directory_group_person" (
  "group_id" text NOT NULL REFERENCES "directory_group" ("id") ON DELETE CASCADE,
  "person_id" text NOT NULL REFERENCES "directory_person" ("id") ON DELETE CASCADE,
  PRIMARY KEY ("group_id", "person_id")
);
CREATE INDEX "directory_group_person_person_idx" ON "directory_group_person" ("person_id");

-- What each sync did, or would do.
CREATE TABLE "directory_run" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation_directory" ("organisation_id") ON DELETE CASCADE,
  "status" text NOT NULL CHECK ("status" IN ('waiting', 'done', 'failed', 'dropped')),
  "changes" jsonb NOT NULL DEFAULT '{}',
  -- The list being asked about, kept only until someone says yes or no.
  "snapshot" jsonb,
  "message" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "directory_run_organisation_idx" ON "directory_run" ("organisation_id", "created_at" DESC);

CREATE FUNCTION directory_on_user_delete() RETURNS trigger AS $fn$
BEGIN
  UPDATE directory_person SET closed_at = now() WHERE user_id = OLD.id;
  RETURN OLD;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER directory_user_delete BEFORE DELETE ON "user"
  FOR EACH ROW EXECUTE FUNCTION directory_on_user_delete();

-- Staff console: view-as, account lifecycle, notes, tags, saved views and admin re-entry.

-- One staff member looking at the portal as someone else sees it. Never a session for them.
CREATE TABLE "view_as" (
  "session_id" text PRIMARY KEY REFERENCES "session" ("id") ON DELETE CASCADE,
  "actor_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "target_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL
);

CREATE TABLE "user_lifecycle" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "offboarded_at" timestamptz,
  "leaves_at" timestamptz,
  "leave_reason" text,
  "scheduled_by" text,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "user_lifecycle_leaves_idx" ON "user_lifecycle" ("leaves_at") WHERE "leaves_at" IS NOT NULL;

CREATE TABLE "staff_note" (
  "id" text PRIMARY KEY,
  "entity" text NOT NULL CHECK ("entity" IN ('user', 'org')),
  "entity_id" text NOT NULL,
  "author_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "author_email" text NOT NULL,
  "body" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "staff_note_entity_idx" ON "staff_note" ("entity", "entity_id", "created_at" DESC);

CREATE TABLE "entity_tag" (
  "entity" text NOT NULL CHECK ("entity" IN ('user', 'org')),
  "entity_id" text NOT NULL,
  "tag" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("entity", "entity_id", "tag")
);
CREATE INDEX "entity_tag_tag_idx" ON "entity_tag" ("entity", "tag");

CREATE TABLE "saved_view" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "page" text NOT NULL,
  "name" text NOT NULL,
  "query" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("user_id", "page", "name")
);

-- Last time each session was active in the staff console.
CREATE TABLE "admin_presence" (
  "session_id" text PRIMARY KEY REFERENCES "session" ("id") ON DELETE CASCADE,
  "seen_at" timestamptz NOT NULL DEFAULT now()
);

-- Each try at signing in, kept 30 days: support, attack detection and the insights page.
CREATE TABLE "sign_in_attempt" (
  "id" text PRIMARY KEY,
  "user_id" text REFERENCES "user" ("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "ok" boolean NOT NULL,
  "method" text NOT NULL,
  "reason" text,
  "ip_hash" text NOT NULL,
  "country" text,
  "device" text,
  "at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "sign_in_attempt_email_idx" ON "sign_in_attempt" ("email", "at" DESC);
CREATE INDEX "sign_in_attempt_ip_idx" ON "sign_in_attempt" ("ip_hash", "at" DESC);
CREATE INDEX "sign_in_attempt_at_idx" ON "sign_in_attempt" ("at");

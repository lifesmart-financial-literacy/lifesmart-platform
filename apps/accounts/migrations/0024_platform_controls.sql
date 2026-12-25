-- Platform controls: feature flags, notices, maintenance mode, email wording, suppression.

CREATE TABLE "feature_flag" (
  "key" text PRIMARY KEY CHECK ("key" ~ '^[a-z][a-z0-9-]{1,59}$'),
  "description" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT false,
  -- Empty rules mean everyone. Otherwise any match turns it on.
  "organisations" text[] NOT NULL DEFAULT '{}',
  "levels" text[] NOT NULL DEFAULT '{}',
  "percentage" integer CHECK ("percentage" BETWEEN 0 AND 100),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" text
);

CREATE TABLE "notice" (
  "id" text PRIMARY KEY,
  "kind" text NOT NULL CHECK ("kind" IN ('info', 'warning', 'incident')),
  "message" text NOT NULL,
  "link" text,
  "audience" text NOT NULL CHECK ("audience" IN ('everyone', 'sign-in', 'signed-in', 'staff')),
  "organisation_id" text REFERENCES "organisation" ("id") ON DELETE CASCADE,
  "starts_at" timestamptz NOT NULL DEFAULT now(),
  "ends_at" timestamptz,
  "created_by" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "notice_live_idx" ON "notice" ("starts_at", "ends_at");

CREATE TABLE "platform_setting" (
  "key" text PRIMARY KEY,
  "value" jsonb NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" text
);

-- Every edit is a new row. The newest per wording and organisation is the one sent.
CREATE TABLE "email_wording" (
  "id" text PRIMARY KEY,
  "wording" text NOT NULL,
  "organisation_id" text REFERENCES "organisation" ("id") ON DELETE CASCADE,
  -- Null goes back to the built-in wording.
  "content" jsonb,
  "created_by" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "email_wording_latest_idx" ON "email_wording" ("wording", "created_at" DESC);

CREATE TABLE "email_suppression" (
  "email" text PRIMARY KEY,
  "reason" text NOT NULL CHECK ("reason" IN ('bounced', 'complained', 'manual')),
  "note" text,
  "created_by" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

-- One alert per thing, so a daily check does not send the same email every day.
CREATE TABLE "sent_alert" (
  "key" text PRIMARY KEY,
  "at" timestamptz NOT NULL DEFAULT now()
);

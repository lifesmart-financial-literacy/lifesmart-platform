-- Which optional emails somebody wants. Security, invitations themselves and passwords always go.
ALTER TABLE "user" ADD COLUMN "notify_email_invites" boolean NOT NULL DEFAULT true;
-- Off until somebody asks for it.
ALTER TABLE "user" ADD COLUMN "notify_email_weekly" boolean NOT NULL DEFAULT false;
-- Set from the link in a reminder, by somebody who has no account to keep a choice in.
ALTER TABLE "invite" ADD COLUMN "no_reminders" boolean NOT NULL DEFAULT false;

-- An account its owner asked to delete. It goes with the account, or when they change their mind.
CREATE TABLE "account_deletion" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "requested_at" timestamptz NOT NULL DEFAULT now(),
  "delete_after" timestamptz NOT NULL,
  -- Why it could not be deleted when its time came. Tried again every hour.
  "held" text
);
CREATE INDEX "account_deletion_due_idx" ON "account_deletion" ("delete_after");

-- A link in an email to a copy of somebody's own data. The copy is made when it is opened.
CREATE TABLE "data_copy_link" (
  "token_hash" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "data_copy_link_user_idx" ON "data_copy_link" ("user_id");

-- Each time somebody signed in says yes or no to analytics.
CREATE TABLE "analytics_choice" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "allowed" boolean NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "analytics_choice_user_idx" ON "analytics_choice" ("user_id", "created_at" DESC);

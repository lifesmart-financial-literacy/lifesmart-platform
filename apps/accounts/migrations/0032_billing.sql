-- What an organisation can subscribe to. The price itself lives in Stripe.
CREATE TABLE IF NOT EXISTS "billing_plan" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "price_id" text NOT NULL UNIQUE,
  "tools" text[] NOT NULL,
  -- False: one price however many people there are, and no seat limit.
  "per_seat" boolean NOT NULL DEFAULT true,
  -- Organisations can choose it themselves and pay by card.
  "self_serve" boolean NOT NULL DEFAULT false,
  "archived" boolean NOT NULL DEFAULT false,
  -- Copied from the price, to show it. Null when the price depends on the amount.
  "amount" integer,
  "currency" text NOT NULL,
  "every" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "billing_customer" (
  "organisation_id" text PRIMARY KEY REFERENCES "organisation"("id") ON DELETE CASCADE,
  "customer_id" text NOT NULL UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

-- Copies of what Stripe says. "read_at" is when it was asked, so an older answer never wins.
CREATE TABLE IF NOT EXISTS "billing_subscription" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation"("id") ON DELETE CASCADE,
  "status" text NOT NULL,
  "items" jsonb NOT NULL,
  "collection" text NOT NULL,
  "renews_at" timestamptz,
  "cancel_at" timestamptz,
  "created_at" timestamptz NOT NULL,
  "read_at" timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS "billing_subscription_org_idx" ON "billing_subscription" ("organisation_id");

CREATE TABLE IF NOT EXISTS "billing_invoice" (
  "id" text PRIMARY KEY,
  "organisation_id" text NOT NULL REFERENCES "organisation"("id") ON DELETE CASCADE,
  "number" text,
  "status" text NOT NULL,
  "total" integer NOT NULL,
  "remaining" integer NOT NULL,
  "currency" text NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "collection" text NOT NULL,
  "due_at" timestamptz,
  "url" text,
  "pdf" text,
  "created_at" timestamptz NOT NULL,
  "read_at" timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS "billing_invoice_org_idx"
  ON "billing_invoice" ("organisation_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "billing_invoice_open_idx" ON "billing_invoice" ("due_at") WHERE status = 'open';

-- Every message from Stripe that has been dealt with, so a repeat does nothing.
CREATE TABLE IF NOT EXISTS "stripe_event" (
  "id" text PRIMARY KEY,
  "type" text NOT NULL,
  "received_at" timestamptz NOT NULL DEFAULT now(),
  "done_at" timestamptz
);

-- "billed": a subscription decides this one. "before_billing" is what somebody had set by hand,
-- which comes back when the subscription ends.
ALTER TABLE "organisation_entitlement" ADD COLUMN IF NOT EXISTS "billed" boolean NOT NULL DEFAULT false;
ALTER TABLE "organisation_entitlement" ADD COLUMN IF NOT EXISTS "before_billing" jsonb;

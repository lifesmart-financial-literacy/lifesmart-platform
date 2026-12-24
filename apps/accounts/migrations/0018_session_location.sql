-- Approximate sign-in place (Cloudflare city and country) on each session.
-- Apply with `npm run db:migrate` (reads DATABASE_URL). Idempotent. Do not run against
-- production from an agent.

ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "city" text;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "country" text;

-- Indexes for admin directory filters and cursor-paged lists (ENG-30).
-- Idempotent. Do not apply to production from an agent.
-- email_log has no created_at column; sent_at is the timestamp used for paging.

CREATE INDEX IF NOT EXISTS "user_created_at_idx" ON "user" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "user_email_lower_idx" ON "user" (lower("email"));

CREATE INDEX IF NOT EXISTS "audit_log_created_id_idx" ON "audit_log" ("created_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "email_log_sent_id_idx" ON "email_log" ("sent_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "invite_created_id_idx" ON "invite" ("created_at" DESC, "id" DESC);

-- Leading-wildcard LIKE '%q%' cannot use a btree on email. pg_trgm lets ILIKE / LIKE
-- '%q%' use a GIN scan; prefix matches can still use user_email_lower_idx.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "user_email_trgm_idx" ON "user" USING gin (lower("email") gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "user_name_trgm_idx" ON "user" USING gin (lower(coalesce("name", '')) gin_trgm_ops);

-- Policy acceptance, a tamper-evident audit log, access reviews and emergency accounts.

-- ---- Policies people and organisations agree to
CREATE TABLE "policy_version" (
  "id" text PRIMARY KEY,
  "policy" text NOT NULL CHECK ("policy" IN ('privacy', 'terms', 'dpa')),
  "version" text NOT NULL,
  -- Null uses the address in PRIVACY_URL or TERMS_URL.
  "url" text,
  "summary" text,
  -- True: people who agreed to an older version are asked again.
  "ask_again" boolean NOT NULL DEFAULT false,
  "created_by" text,
  "published_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("policy", "version")
);
INSERT INTO "policy_version" ("id", "policy", "version")
VALUES ('privacy-1', 'privacy', '1'), ('terms-1', 'terms', '1');

-- Kept when the person is deleted: it is the evidence that they agreed.
CREATE TABLE "policy_acceptance" (
  "id" text PRIMARY KEY,
  "policy_version_id" text NOT NULL REFERENCES "policy_version" ("id"),
  "user_id" text NOT NULL,
  "organisation_id" text,
  "accepted_by" text NOT NULL,
  "via" text NOT NULL,
  "accepted_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "policy_acceptance_person_idx"
  ON "policy_acceptance" ("user_id", "policy_version_id") WHERE "organisation_id" IS NULL;
CREATE UNIQUE INDEX "policy_acceptance_organisation_idx"
  ON "policy_acceptance" ("organisation_id", "policy_version_id") WHERE "organisation_id" IS NOT NULL;
CREATE INDEX "policy_acceptance_version_idx" ON "policy_acceptance" ("policy_version_id", "accepted_at");

-- ---- Audit log: each row's hash covers the row before it, so an edit or a gap shows.
CREATE TABLE "audit_chain" (
  "id" text PRIMARY KEY DEFAULT 'main' CHECK ("id" = 'main'),
  "head_seq" bigint NOT NULL DEFAULT 0,
  "head_hash" text NOT NULL DEFAULT '',
  -- The last row that retention removed. The first row still here follows it.
  "floor_seq" bigint NOT NULL DEFAULT 0,
  "floor_hash" text NOT NULL DEFAULT ''
);
INSERT INTO "audit_chain" ("id") VALUES ('main');

ALTER TABLE "audit_log" ADD COLUMN "seq" bigint, ADD COLUMN "hash" text;

CREATE FUNCTION "audit_row_hash"("prev" text, "r" "audit_log") RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    prev, r.seq, r.id, r.actor_id, r.actor_email, r.action, r.target, r.detail, r.ip, r.request_id,
    extract(epoch FROM r.created_at)::text
  )::text, 'UTF8')), 'hex')
$$;

DO $$
DECLARE
  r "audit_log";
  n bigint := 0;
  h text := '';
BEGIN
  FOR r IN SELECT * FROM "audit_log" ORDER BY "created_at", "id" LOOP
    n := n + 1;
    r.seq := n;
    h := audit_row_hash(h, r);
    UPDATE "audit_log" SET "seq" = n, "hash" = h WHERE "id" = r.id;
  END LOOP;
  UPDATE "audit_chain" SET "head_seq" = n, "head_hash" = h;
END $$;

ALTER TABLE "audit_log" ALTER COLUMN "seq" SET NOT NULL, ALTER COLUMN "hash" SET NOT NULL;
CREATE UNIQUE INDEX "audit_log_seq_idx" ON "audit_log" ("seq");

CREATE FUNCTION "audit_log_link"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  chain "audit_chain";
BEGIN
  INSERT INTO "audit_chain" ("id") VALUES ('main') ON CONFLICT DO NOTHING;
  -- The row lock puts writers in single file, so no two rows can follow the same one.
  SELECT * INTO chain FROM "audit_chain" WHERE "id" = 'main' FOR UPDATE;
  NEW.seq := chain.head_seq + 1;
  NEW.hash := audit_row_hash(chain.head_hash, NEW);
  UPDATE "audit_chain" SET "head_seq" = NEW.seq, "head_hash" = NEW.hash WHERE "id" = 'main';
  RETURN NEW;
END $$;
CREATE TRIGGER "audit_log_link" BEFORE INSERT ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION "audit_log_link"();

CREATE FUNCTION "audit_log_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('ls.audit_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log rows cannot be changed or deleted';
END $$;
CREATE TRIGGER "audit_log_fixed" BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION "audit_log_fixed"();

-- Retention: only whole stretches from the start, and never rows still waiting to be copied out.
CREATE FUNCTION "purge_audit_log"("days" integer, "copied_to" bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  upto bigint;
  removed integer;
BEGIN
  SELECT coalesce(min("seq") FILTER (WHERE "created_at" >= now() - make_interval(days => days)) - 1,
                  max("seq"))
    INTO upto FROM "audit_log";
  upto := least(upto, coalesce(copied_to, upto));
  UPDATE "audit_chain" c SET "floor_seq" = a.seq, "floor_hash" = a.hash
    FROM "audit_log" a WHERE a.seq = upto;
  PERFORM set_config('ls.audit_retention', 'on', true);
  DELETE FROM "audit_log" WHERE "seq" <= upto;
  GET DIAGNOSTICS removed = ROW_COUNT;
  PERFORM set_config('ls.audit_retention', 'off', true);
  RETURN removed;
END $$;

-- The first place the chain does not hold, or no rows when it does.
CREATE FUNCTION "audit_log_breaks"() RETURNS TABLE ("seq" bigint, "problem" text)
LANGUAGE sql STABLE AS $$
  WITH linked AS (
    SELECT a AS r, a.seq AS n, a.hash AS h,
      coalesce(lag(a.seq) OVER w, c.floor_seq) AS prev_seq,
      coalesce(lag(a.hash) OVER w, c.floor_hash) AS prev_hash
    FROM "audit_log" a CROSS JOIN "audit_chain" c
    WINDOW w AS (ORDER BY a.seq)
  ), wrong AS (
    SELECT n, CASE WHEN n <> prev_seq + 1 THEN 'missing' ELSE 'changed' END AS problem
    FROM linked WHERE n <> prev_seq + 1 OR h <> audit_row_hash(prev_hash, r)
    UNION ALL
    SELECT c.head_seq, 'missing' FROM "audit_chain" c
    WHERE c.head_seq > c.floor_seq
      AND NOT EXISTS (SELECT 1 FROM "audit_log" a WHERE a.seq = c.head_seq AND a.hash = c.head_hash)
  )
  SELECT n, problem FROM wrong ORDER BY n LIMIT 1
$$;

-- Signed by the Worker, whose key is not in the database, so rebuilding the chain shows too.
CREATE TABLE "audit_checkpoint" (
  "seq" bigint PRIMARY KEY,
  "hash" text NOT NULL,
  "key_id" text NOT NULL,
  "signature" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

-- How far each copy of the log has got: "stream" (a SIEM) and "archive" (R2).
CREATE TABLE "audit_copy" (
  "name" text PRIMARY KEY,
  "seq" bigint NOT NULL DEFAULT 0,
  "last_ok_at" timestamptz,
  "last_error" text
);

-- ---- Access reviews: who has owner or admin access, and should they still?
CREATE TABLE "access_review" (
  "id" text PRIMARY KEY,
  "opened_at" timestamptz NOT NULL DEFAULT now(),
  "due_at" timestamptz NOT NULL,
  "closed_at" timestamptz
);
CREATE UNIQUE INDEX "access_review_open_idx" ON "access_review" ((true)) WHERE "closed_at" IS NULL;
CREATE TABLE "access_review_item" (
  "review_id" text NOT NULL REFERENCES "access_review" ("id") ON DELETE CASCADE,
  "user_id" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "level" text NOT NULL,
  "decision" text CHECK ("decision" IN ('keep', 'changed')),
  "decided_by" text,
  "decided_at" timestamptz,
  PRIMARY KEY ("review_id", "user_id")
);

-- ---- Emergency accounts: owners kept for when nobody else can get in.
CREATE TABLE "emergency_account" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "kept_at" text NOT NULL,
  "added_by" text,
  "added_at" timestamptz NOT NULL DEFAULT now(),
  "last_used_at" timestamptz
);

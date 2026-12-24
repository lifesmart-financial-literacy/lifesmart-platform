-- API key limits and history, and outbound webhooks (PRJ-2226, PRJ-2227).

-- ---- API keys

ALTER TABLE "api_keys" ADD COLUMN "allowed_networks" text[] NOT NULL DEFAULT ARRAY[]::text[];
ALTER TABLE "api_keys" ADD COLUMN "max_per_minute" integer CHECK ("max_per_minute" > 0);

-- One row per check. `outcome` is 'ok' or why the key was refused.
CREATE TABLE "api_key_use" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "key_id" text NOT NULL REFERENCES "api_keys"("id") ON DELETE CASCADE,
  "at" timestamptz NOT NULL DEFAULT now(),
  "endpoint" text,
  "ip" text,
  "outcome" text NOT NULL
);
CREATE INDEX "api_key_use_key_idx" ON "api_key_use" ("key_id", "at" DESC);
CREATE INDEX "api_key_use_at_idx" ON "api_key_use" ("at");

-- ---- Webhooks

CREATE TABLE "webhook_endpoint" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "url" text NOT NULL,
  -- Encrypted with BETTER_AUTH_SECRET: signing needs the value itself, so a hash will not do.
  "secret" text NOT NULL,
  "events" text[] NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "created_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "webhook_event" (
  "id" text PRIMARY KEY DEFAULT 'evt_' || replace(gen_random_uuid()::text, '-', ''),
  "type" text NOT NULL,
  -- Ids only, never a name or an email address.
  "data" jsonb NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "webhook_event_created_idx" ON "webhook_event" ("created_at");

CREATE TABLE "webhook_delivery" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "endpoint_id" text NOT NULL REFERENCES "webhook_endpoint"("id") ON DELETE CASCADE,
  "event_id" text NOT NULL REFERENCES "webhook_event"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'waiting' CHECK ("status" IN ('waiting', 'delivered', 'failed')),
  "attempts" integer NOT NULL DEFAULT 0,
  "next_at" timestamptz NOT NULL DEFAULT now(),
  "last_at" timestamptz,
  "response_status" integer,
  "error" text,
  UNIQUE ("endpoint_id", "event_id")
);
CREATE INDEX "webhook_delivery_due_idx" ON "webhook_delivery" ("next_at") WHERE "status" = 'waiting';
CREATE INDEX "webhook_delivery_event_idx" ON "webhook_delivery" ("event_id");

-- Triggers, not application code: the CLI scripts, jobs and every admin route change these tables,
-- and an event written in the same transaction as the change can neither be lost nor invented.
-- With no endpoint listening it writes nothing.
CREATE FUNCTION webhook_emit(kind text, payload jsonb) RETURNS void AS $fn$
DECLARE
  made text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM webhook_endpoint WHERE enabled AND kind = ANY (events)) THEN
    RETURN;
  END IF;
  -- Saving three roles in one transaction is one change.
  IF EXISTS (
    SELECT 1 FROM webhook_event WHERE type = kind AND data = payload AND created_at = now()
  ) THEN
    RETURN;
  END IF;
  INSERT INTO webhook_event (type, data) VALUES (kind, payload) RETURNING id INTO made;
  INSERT INTO webhook_delivery (endpoint_id, event_id)
    SELECT id, made FROM webhook_endpoint WHERE enabled AND kind = ANY (events);
END;
$fn$ LANGUAGE plpgsql;

CREATE FUNCTION webhook_on_user() RETURNS trigger AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM webhook_emit('user.created', jsonb_build_object('userId', NEW.id));
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM webhook_emit('user.deleted', jsonb_build_object('userId', OLD.id));
  ELSE
    IF COALESCE(NEW.banned, false) AND NOT COALESCE(OLD.banned, false) THEN
      PERFORM webhook_emit('user.disabled', jsonb_build_object('userId', NEW.id));
    ELSIF COALESCE(OLD.banned, false) AND NOT COALESCE(NEW.banned, false) THEN
      PERFORM webhook_emit('user.enabled', jsonb_build_object('userId', NEW.id));
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      PERFORM webhook_emit('user.email_changed', jsonb_build_object('userId', NEW.id));
    END IF;
  END IF;
  RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER webhook_user AFTER INSERT OR UPDATE OR DELETE ON "user"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_user();

CREATE FUNCTION webhook_on_access() RETURNS trigger AS $fn$
BEGIN
  PERFORM webhook_emit('user.roles_changed',
    jsonb_build_object('userId', CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END));
  RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER webhook_user_role AFTER INSERT OR DELETE ON "user_role"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_access();
CREATE TRIGGER webhook_override AFTER INSERT OR UPDATE OR DELETE ON "permission_override"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_access();

CREATE FUNCTION webhook_on_member() RETURNS trigger AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM webhook_emit('organisation.member_removed',
      jsonb_build_object('organisationId', OLD.organisation_id, 'userId', OLD.user_id));
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM webhook_emit('organisation.member_added', jsonb_build_object(
      'organisationId', NEW.organisation_id, 'userId', NEW.user_id, 'role', NEW.role));
  ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM webhook_emit('organisation.member_role_changed', jsonb_build_object(
      'organisationId', NEW.organisation_id, 'userId', NEW.user_id, 'role', NEW.role));
  END IF;
  RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER webhook_member AFTER INSERT OR UPDATE OR DELETE ON "organisation_member"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_member();

CREATE FUNCTION webhook_on_entitlement() RETURNS trigger AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM webhook_emit('organisation.tool_removed',
      jsonb_build_object('organisationId', OLD.organisation_id, 'toolId', OLD.tool_id));
  ELSIF TG_OP = 'INSERT' OR (NEW.status, NEW.seats, NEW.starts_at, NEW.ends_at)
        IS DISTINCT FROM (OLD.status, OLD.seats, OLD.starts_at, OLD.ends_at) THEN
    PERFORM webhook_emit('organisation.tool_changed', jsonb_build_object(
      'organisationId', NEW.organisation_id, 'toolId', NEW.tool_id, 'status', NEW.status));
  END IF;
  RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER webhook_entitlement AFTER INSERT OR UPDATE OR DELETE ON "organisation_entitlement"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_entitlement();

CREATE FUNCTION webhook_on_organisation() RETURNS trigger AS $fn$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM webhook_emit('organisation.status_changed',
      jsonb_build_object('organisationId', NEW.id, 'status', NEW.status));
  END IF;
  RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER webhook_organisation AFTER UPDATE ON "organisation"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_organisation();

-- Clearing out sessions that had already run out is not news.
CREATE FUNCTION webhook_on_session() RETURNS trigger AS $fn$
BEGIN
  IF OLD.expires_at > now() THEN
    PERFORM webhook_emit('session.ended',
      jsonb_build_object('userId', OLD.user_id, 'sessionId', OLD.id));
  END IF;
  RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;
CREATE TRIGGER webhook_session AFTER DELETE ON "session"
  FOR EACH ROW EXECUTE FUNCTION webhook_on_session();

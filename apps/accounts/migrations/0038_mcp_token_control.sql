-- Developer MCP tokens: optional expiry, a sealed copy for the owner to copy later, and one row
-- for every request a token makes.
ALTER TABLE "mcp_token" ALTER COLUMN "expires_at" DROP NOT NULL;
-- Encrypted with the site secrets. Null for tokens made before copies were kept.
ALTER TABLE "mcp_token" ADD COLUMN "secret" text;

CREATE TABLE "mcp_request" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "token_id" text NOT NULL REFERENCES "mcp_token" ("id") ON DELETE CASCADE,
  "at" timestamptz NOT NULL DEFAULT now(),
  "protocol" text NOT NULL CHECK ("protocol" IN ('mcp', 'http')),
  "method" text NOT NULL,
  "endpoint" text,
  "status" integer NOT NULL,
  "outcome" text NOT NULL CHECK ("outcome" IN ('ok', 'error', 'denied', 'rate_limit')),
  "error" text,
  "duration_ms" integer NOT NULL DEFAULT 0,
  "ip" text,
  "user_agent" text
);
CREATE INDEX "mcp_request_token_idx" ON "mcp_request" ("token_id", "at" DESC);
CREATE INDEX "mcp_request_at_idx" ON "mcp_request" ("at");

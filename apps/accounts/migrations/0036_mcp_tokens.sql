-- Tokens for the developer MCP server and API (docs/developers/mcp.md). Only one person may ever
-- use them: the code checks the owner's address on every request, so a row here is never enough by
-- itself. The token is shown once, when it is made. This table keeps its hash and nothing else.
CREATE TABLE "mcp_token" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL CHECK (length("name") BETWEEN 1 AND 60),
  "token_hash" text NOT NULL UNIQUE,
  -- The first characters, so the owner can tell which token is which.
  "prefix" text NOT NULL,
  "scopes" text[] NOT NULL CHECK (
    cardinality("scopes") > 0 AND "scopes" <@ ARRAY['read', 'write', 'destructive']
  ),
  "expires_at" timestamptz NOT NULL,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz,
  -- Set on a token that a newer one replaced.
  "replaced_by" text REFERENCES "mcp_token" ("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "mcp_token_user_idx" ON "mcp_token" ("user_id", "created_at" DESC);
CREATE INDEX "mcp_token_replaced_by_idx" ON "mcp_token" ("replaced_by");

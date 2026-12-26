-- Endpoint names a developer token is limited to inside each scope kind. Empty means all
-- endpoints that its scopes allow.
ALTER TABLE "mcp_token"
  ADD COLUMN "permissions" text[] NOT NULL DEFAULT ARRAY[]::text[];

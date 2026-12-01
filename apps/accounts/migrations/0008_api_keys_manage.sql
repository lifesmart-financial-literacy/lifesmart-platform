-- api_keys.manage: create, rotate, revoke and push Analytics API keys from accounts.
-- Admin only. Leadership / Staff / Intern must not receive it. Idempotent.
-- Do NOT apply from this PR; Humza runs it after merge (after 0007_api_keys.sql).

INSERT INTO "role_permission" ("role_id", "permission")
SELECT "id", 'api_keys.manage' FROM "role" WHERE "id" = 'admin'
ON CONFLICT DO NOTHING;

DELETE FROM "role_permission"
WHERE "role_id" IN ('leadership', 'staff', 'intern')
  AND "permission" = 'api_keys.manage';

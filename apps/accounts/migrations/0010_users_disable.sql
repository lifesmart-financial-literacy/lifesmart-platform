-- accounts.users.disable: dedicated permission to disable / re-enable accounts.
-- Renames the previous accounts.users.manage key in stored role grants and overrides.
-- Admin always has every catalogue key (implicitAll); Leadership keeps the grant.
-- Idempotent. Do NOT apply from this PR; Humza runs it after merge (after 0009).

UPDATE "role_permission"
SET "permission" = 'accounts.users.disable'
WHERE "permission" = 'accounts.users.manage';

UPDATE "permission_override"
SET "permission" = 'accounts.users.disable'
WHERE "permission" = 'accounts.users.manage';

INSERT INTO "role_permission" ("role_id", "permission")
SELECT "id", 'accounts.users.disable' FROM "role" WHERE "id" IN ('admin', 'leadership')
ON CONFLICT DO NOTHING;

-- Drop the old key if any role still carries it after the rename above.
DELETE FROM "role_permission" WHERE "permission" = 'accounts.users.manage';
DELETE FROM "permission_override" WHERE "permission" = 'accounts.users.manage';

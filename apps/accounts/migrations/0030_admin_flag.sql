-- Before access levels, one column ("user"."role" = 'admin') made somebody an admin. From this
-- release only access levels do, so anyone who has the column and no level gets the Admin level.
-- The column stays, because Better Auth's admin plugin owns it, and mirrors the level.

INSERT INTO "user_role" ("user_id", "role_id")
SELECT u."id", r."id" FROM "user" u JOIN "role" r ON r."id" = 'admin'
WHERE u."role" = 'admin' AND u."principal" = 'employee'
  AND NOT EXISTS (
    SELECT 1 FROM "user_role" h WHERE h."user_id" = u."id" AND h."role_id" IN ('admin', 'owner')
  )
ON CONFLICT DO NOTHING;

UPDATE "user" SET "role" = 'user'
WHERE "role" = 'admin' AND NOT EXISTS (
  SELECT 1 FROM "user_role" h WHERE h."user_id" = "user"."id" AND h."role_id" IN ('admin', 'owner')
);

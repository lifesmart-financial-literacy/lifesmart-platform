-- analytics.view: open the all-apps analytics dashboard (analytics.lifesmartfinance.com).
-- Admin and Leadership get it; Staff and Intern do not. Idempotent: safe to re-run.
-- Roles that do not exist yet are skipped (ensureSystemRoles seeds them from the catalogue,
-- which already includes the key for Admin and Leadership).

INSERT INTO "role_permission" ("role_id", "permission")
SELECT "id", 'analytics.view' FROM "role" WHERE "id" IN ('admin', 'leadership')
ON CONFLICT DO NOTHING;

DELETE FROM "role_permission" WHERE "role_id" IN ('staff', 'intern') AND "permission" = 'analytics.view';

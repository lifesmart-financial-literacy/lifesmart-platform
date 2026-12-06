-- Keep the Cafe Open: Intern (and every level above) can host a cafe session.
-- Code catalogue already includes cafe.sessions.host on Intern; the live
-- Intern/Staff/Leadership rows lagged because ensureSystemRoles only re-synced
-- Admin and Owner. Idempotent. Apply after 0015_organisations.sql.

INSERT INTO "role_permission" ("role_id", "permission")
SELECT r.id, 'cafe.sessions.host'
FROM "role" r
WHERE r.id IN ('intern', 'staff', 'leadership', 'admin', 'owner')
ON CONFLICT DO NOTHING;

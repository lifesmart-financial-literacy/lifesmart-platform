-- Audit logs are deleted after a month to keep the free Neon database small.
ALTER TABLE "log_settings" ALTER COLUMN "audit_retention_days" SET DEFAULT 30;
UPDATE "log_settings"
  SET "audit_retention_days" = 30
  WHERE "audit_retention_days" = 365;

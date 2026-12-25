-- One row for each backup and each test restore, written by scripts/backup.mjs. The Worker reads it
-- to warn when a backup is late, so it notices even if the thing that makes them has stopped.

CREATE TABLE "backup_run" (
  "id" text PRIMARY KEY,
  -- 'backup': saved, after being restored into an empty database and counted.
  -- 'restore': a person took a saved file and the private key, and restored it.
  "kind" text NOT NULL CHECK ("kind" IN ('backup', 'restore')),
  "finished_at" timestamptz NOT NULL DEFAULT now(),
  "file" text NOT NULL,
  "bytes" bigint NOT NULL,
  "rows" bigint NOT NULL,
  "seconds" integer NOT NULL,
  "made_by" text NOT NULL
);

CREATE INDEX "backup_run_kind_idx" ON "backup_run" ("kind", "finished_at" DESC);

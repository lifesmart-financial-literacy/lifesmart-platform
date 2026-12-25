-- Nobody could choose a language until now, so every row said English by default. Empty means
-- "not chosen": the browser's own language is used.
ALTER TABLE "user_setting" ALTER COLUMN "language" DROP NOT NULL;
ALTER TABLE "user_setting" ALTER COLUMN "language" DROP DEFAULT;
UPDATE "user_setting" SET "language" = NULL;

-- Pronouns are not part of the staff profile.
-- Safe if 0013 already added the column, and safe if it never did.
ALTER TABLE "user" DROP COLUMN IF EXISTS "pronouns";

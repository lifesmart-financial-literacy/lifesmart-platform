-- A colour a person picks for the accent in their own account. Null keeps the default.
ALTER TABLE "user_setting"
  ADD COLUMN "accent" text CHECK ("accent" IS NULL OR "accent" ~ '^#[0-9a-f]{6}$');

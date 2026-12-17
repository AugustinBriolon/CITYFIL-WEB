-- Additive only: when a runner who stopped running was last reminded, so a quiet spell gets one reminder, never more.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nudged_at" timestamp with time zone;

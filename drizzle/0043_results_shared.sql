-- Additive only (ADR 0112): when a runner agreed to show their results to others; null while they have not.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "results_shared_at" timestamp with time zone;

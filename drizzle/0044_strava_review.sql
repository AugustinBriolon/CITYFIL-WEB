-- Additive only (ADR 0114): when a runner's Strava runs were last read again, and how many Strava no longer gave.
ALTER TABLE "strava_accounts" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "strava_accounts" ADD COLUMN IF NOT EXISTS "unconfirmed_runs" integer;

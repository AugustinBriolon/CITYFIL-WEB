-- Additive only (ADR 0066): every existing activity keeps its row and becomes source 'strava'; nothing is deleted.
ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'strava' NOT NULL;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "recorded_run_ids" INCREMENT BY -1 MINVALUE -9223372036854775808 MAXVALUE -1 START WITH -1;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "activities_recorded_run_idx" ON "activities" ("user_id","external_id") WHERE "source" = 'cityfil';

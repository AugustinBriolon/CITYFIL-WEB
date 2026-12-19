-- Additive only: runs matched since their street offset was last measured. Existing runs were measured when matched.
ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "street_offset_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activities_street_offset_pending_idx" ON "activities" USING btree ("strava_activity_id") WHERE "activities"."street_offset_pending";

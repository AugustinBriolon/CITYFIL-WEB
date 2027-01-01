-- Destructive, on purpose (ADR 0115): run only once the code that no longer reads the column is live. Runs matched on a
-- full trace are matched again on the simplified one.
UPDATE "activities" SET "coverage_matched_at" = NULL WHERE "source" = 'strava' AND "full_polyline" <> '' AND "full_polyline" <> "summary_polyline";
--> statement-breakpoint
ALTER TABLE "activities" DROP COLUMN "full_polyline";

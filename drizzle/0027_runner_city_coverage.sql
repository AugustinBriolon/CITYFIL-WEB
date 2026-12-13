-- Additive only: a table derived from activity_street_segments (ADR 0059), safe to drop and rebuild at any time.
CREATE TABLE IF NOT EXISTS "runner_city_coverage" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"area_id" bigint NOT NULL,
	"covered_meters" double precision NOT NULL,
	"strict_covered_meters" double precision NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runner_city_coverage_user_id_area_id_pk" PRIMARY KEY("user_id","area_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runner_city_coverage_area_id_index" ON "runner_city_coverage" USING btree ("area_id");

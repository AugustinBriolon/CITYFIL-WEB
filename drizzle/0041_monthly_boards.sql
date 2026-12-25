-- Additive only (ADR 0101): streets never run before among a month's, and who came first in each city and neighbourhood.
ALTER TABLE "runner_stats" ADD COLUMN IF NOT EXISTS "season_new_meters" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "city_season_champions" (
	"season_id" text NOT NULL,
	"area_id" bigint NOT NULL REFERENCES "areas"("osm_relation_id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"meters" double precision NOT NULL,
	CONSTRAINT "city_season_champions_area_id_season_id_pk" PRIMARY KEY("area_id","season_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "zone_season_champions" (
	"season_id" text NOT NULL,
	"zone_id" bigint NOT NULL REFERENCES "city_zones"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"meters" double precision NOT NULL,
	CONSTRAINT "zone_season_champions_zone_id_season_id_pk" PRIMARY KEY("zone_id","season_id")
);

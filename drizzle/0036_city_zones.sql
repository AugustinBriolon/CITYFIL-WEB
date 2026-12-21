-- Additive only: a city's neighbourhoods, who conquered them, and a runner's weeks in a row (ADR 0092).
CREATE TABLE IF NOT EXISTS "city_zones" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"area_id" bigint NOT NULL,
	"name" text NOT NULL,
	"center" geometry(Point, 4326) NOT NULL,
	"boundary" geometry(MultiPolygon, 4326) NOT NULL,
	"street_length_meters" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "city_zones_area_id_areas_osm_relation_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("osm_relation_id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "city_zones_area_id_index" ON "city_zones" ("area_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "zone_conquests" (
	"user_id" uuid NOT NULL,
	"zone_id" bigint NOT NULL,
	"conquered_at" timestamp with time zone NOT NULL,
	"own_conquered_at" timestamp with time zone,
	CONSTRAINT "zone_conquests_user_id_zone_id_pk" PRIMARY KEY("user_id","zone_id"),
	CONSTRAINT "zone_conquests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade,
	CONSTRAINT "zone_conquests_zone_id_city_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."city_zones"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "zone_conquests_zone_id_index" ON "zone_conquests" ("zone_id");
--> statement-breakpoint
ALTER TABLE "street_segments" ADD COLUMN IF NOT EXISTS "zone_id" bigint;
--> statement-breakpoint
ALTER TABLE "runner_stats" ADD COLUMN IF NOT EXISTS "streak_weeks" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "runner_stats" ADD COLUMN IF NOT EXISTS "streak_last_week" text;

-- Additive only (ADR 0062): a new table derived from OpenStreetMap, and a nullable column. No existing row changes.
CREATE TABLE IF NOT EXISTS "city_places" (
	"area_id" bigint NOT NULL REFERENCES "areas"("osm_relation_id") ON DELETE cascade,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"area_square_meters" double precision,
	"path_meters" double precision NOT NULL,
	CONSTRAINT "city_places_area_id_kind_name_pk" PRIMARY KEY("area_id","kind","name")
);
--> statement-breakpoint
ALTER TABLE "areas" ADD COLUMN IF NOT EXISTS "places_imported_at" timestamp with time zone;

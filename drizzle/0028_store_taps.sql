-- Additive only: one new table of daily counters (ADR 0061). No existing table or row is touched.
CREATE TABLE IF NOT EXISTS "store_taps" (
	"day" date NOT NULL,
	"source" text NOT NULL,
	"locale" text NOT NULL,
	"taps" integer NOT NULL,
	CONSTRAINT "store_taps_day_source_locale_pk" PRIMARY KEY("day","source","locale")
);

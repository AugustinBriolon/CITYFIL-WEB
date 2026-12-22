-- INSEE's districts, to cut cities into the neighbourhoods people know (ADR 0094). Filled by scripts/import-districts.ts.
CREATE TABLE IF NOT EXISTS "districts" (
	"code" text PRIMARY KEY NOT NULL,
	"insee_code" text NOT NULL,
	"name" text NOT NULL,
	"boundary" geometry(MultiPolygon, 4326) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "districts_insee_code_index" ON "districts" ("insee_code" text_pattern_ops);

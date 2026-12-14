-- Additive only: one new table of query statistics snapshots (ADR 0065). No existing table or row is touched.
CREATE TABLE IF NOT EXISTS "query_stats" (
	"stats_since" timestamp with time zone NOT NULL,
	"query_id" bigint NOT NULL,
	"query" text NOT NULL,
	"calls" bigint NOT NULL,
	"total_exec_ms" double precision NOT NULL,
	"rows" bigint NOT NULL,
	"shared_blocks_read" bigint NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	CONSTRAINT "query_stats_stats_since_query_id_pk" PRIMARY KEY("stats_since","query_id")
);

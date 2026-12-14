import { sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";

/** Queries kept per snapshot on each count: the costliest in time and the ones returning the most rows. */
export const QUERY_STATS_KEPT = 30;
export const QUERY_STATS_RETENTION_DAYS = 30;

export type QueryStatsRepository = {
  /**
   * Copies the heaviest queries of `pg_stat_statements` into `query_stats` and forgets snapshots past the
   * retention. Returns how many queries were kept; 0 where the extension is not installed.
   */
  snapshot: () => Promise<number>;
};

export function createQueryStatsRepository(database: Database): QueryStatsRepository {
  return {
    async snapshot() {
      // A statement naming a missing view fails as a whole, so the check is its own statement.
      const [extension] = await database.execute<{ present: boolean }>(
        sql`SELECT to_regclass('pg_stat_statements') IS NOT NULL AND to_regclass('pg_stat_statements_info') IS NOT NULL AS present`,
      );
      if (!extension?.present) return 0;
      await database.execute(
        sql`DELETE FROM query_stats WHERE captured_at < now() - make_interval(days => ${QUERY_STATS_RETENTION_DAYS}::int)`,
      );
      // shortcut: a waking that starts and ends between two ticks leaves no row; snapshot more often if one matters.
      const kept = await database.execute(sql`
        WITH totals AS (
          -- One query can have several rows (per role, top level or nested): summed, so the key below is unique.
          SELECT queryid, min(query) AS query, sum(calls) AS calls, sum(total_exec_time) AS total_exec_ms,
                 sum(rows) AS rows, sum(shared_blks_read) AS shared_blocks_read
          FROM pg_stat_statements
          WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) AND queryid IS NOT NULL
          GROUP BY queryid
        ),
        ranked AS (
          SELECT *, row_number() OVER (ORDER BY total_exec_ms DESC) AS by_time,
                 row_number() OVER (ORDER BY rows DESC) AS by_rows
          FROM totals
        )
        INSERT INTO query_stats (stats_since, query_id, query, calls, total_exec_ms, rows, shared_blocks_read, captured_at)
        SELECT info.stats_reset, ranked.queryid, left(ranked.query, 500), ranked.calls, ranked.total_exec_ms,
               ranked.rows, ranked.shared_blocks_read, now()
        FROM ranked, pg_stat_statements_info AS info
        WHERE ranked.by_time <= ${QUERY_STATS_KEPT} OR ranked.by_rows <= ${QUERY_STATS_KEPT}
        ON CONFLICT (stats_since, query_id) DO UPDATE SET
          calls = excluded.calls, total_exec_ms = excluded.total_exec_ms, rows = excluded.rows,
          shared_blocks_read = excluded.shared_blocks_read, captured_at = excluded.captured_at
        RETURNING query_id
      `);
      return kept.length;
    },
  };
}

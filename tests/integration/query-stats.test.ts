import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { createQueryStatsRepository, QUERY_STATS_KEPT } from "@/server/repositories/query-stats-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const queryStats = createQueryStatsRepository(database);

/** Stand-ins for the extension's views, which the test image does not preload. */
async function installStatements(statsReset: string) {
  await database.execute(sql`
    CREATE TABLE pg_stat_statements (
      dbid oid, queryid bigint, toplevel boolean, query text, calls bigint, total_exec_time float8, rows bigint,
      shared_blks_read bigint
    )
  `);
  await database.execute(sql`CREATE TABLE pg_stat_statements_info AS SELECT ${statsReset}::timestamptz AS stats_reset`);
}

async function recordStatement(queryId: number, statement: { calls: number; ms: number; rows: number; top?: boolean }) {
  await database.execute(sql`
    INSERT INTO pg_stat_statements
    SELECT oid, ${queryId}, ${statement.top ?? true}, ${`SELECT ${queryId}`}, ${statement.calls}, ${statement.ms},
           ${statement.rows}, 0
    FROM pg_database WHERE datname = current_database()
  `);
}

const stored = () =>
  database.execute<{ query_id: string; calls: string; rows: string; since: string }>(
    sql`SELECT query_id, calls, rows, stats_since::text AS since FROM query_stats ORDER BY stats_since, query_id`,
  );

beforeEach(() => testDatabase.reset());
afterEach(() => database.execute(sql`DROP TABLE IF EXISTS pg_stat_statements, pg_stat_statements_info`));
afterAll(() => testDatabase.close());

describe("query stats snapshots (ADR 0065)", () => {
  it("keeps nothing where the extension is not installed", async () => {
    expect(await queryStats.snapshot()).toBe(0);
    expect(await stored()).toHaveLength(0);
  });

  it("keeps one row per query and waking, holding its latest totals", async () => {
    await installStatements("2026-12-14T22:00:00Z");
    await recordStatement(1, { calls: 2, ms: 10, rows: 5 });
    await recordStatement(1, { calls: 1, ms: 5, rows: 1, top: false });
    expect(await queryStats.snapshot()).toBe(1);

    await database.execute(sql`UPDATE pg_stat_statements SET calls = 8, rows = 40 WHERE toplevel`);
    expect(await queryStats.snapshot()).toBe(1);
    expect([...(await stored())].map(({ calls, rows }) => ({ calls: Number(calls), rows: Number(rows) }))).toEqual([
      { calls: 9, rows: 41 },
    ]);

    // The database slept and woke: its counters start again, and the earlier waking stays as it was.
    await database.execute(sql`UPDATE pg_stat_statements_info SET stats_reset = '2026-12-14T23:00:00Z'`);
    await database.execute(sql`UPDATE pg_stat_statements SET calls = 1, rows = 1`);
    await queryStats.snapshot();
    expect([...(await stored())].map(({ calls }) => Number(calls))).toEqual([9, 2]);
  });

  it("keeps the costliest queries and the ones returning the most rows, and forgets old snapshots", async () => {
    await installStatements("2026-12-14T22:00:00Z");
    for (let id = 1; id <= QUERY_STATS_KEPT + 2; id += 1)
      await recordStatement(id, { calls: 1, ms: 1000 - id, rows: 0 });
    // Cheapest in time, so out of the first ranking, but it sends the most rows.
    await recordStatement(999, { calls: 1, ms: 0, rows: 1_000_000 });
    await database.execute(sql`
      INSERT INTO query_stats VALUES (now() - interval '31 days', 5000, 'old', 1, 1, 1, 0, now() - interval '31 days')
    `);

    expect(await queryStats.snapshot()).toBe(QUERY_STATS_KEPT + 1);
    const ids = [...(await stored())].map(({ query_id }) => Number(query_id));
    expect(ids).toContain(999);
    expect(ids).not.toContain(QUERY_STATS_KEPT + 2);
    expect(ids).not.toContain(5000);
  });
});

import { sql } from "drizzle-orm";

import { createDatabase, type Database } from "@/server/db/client";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://planet_run:planet_run@localhost:5433/planet_run_test";

export function createTestDatabase() {
  const database = createDatabase(TEST_DATABASE_URL);
  return {
    database,
    reset: () =>
      database.execute(
        sql`TRUNCATE users, push_devices, strava_accounts, activities, areas, city_catalog, user_cities, user_geocode_cells, city_import_queue, usage_events, store_taps, pipeline_leases, query_stats, districts, announcements CASCADE`,
      ),
    close: () => database.$client.end(),
  };
}

/** Every row, in every table of the schema, with a uuid or text column equal to `value`: "table.column" per hit. */
export async function rowsHolding(database: Database, value: string): Promise<string[]> {
  const columns = await database.execute<{ table_name: string; column_name: string }>(sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type IN ('uuid', 'text')`);
  const hits: string[] = [];
  for (const { table_name, column_name } of columns) {
    const found = await database.execute(
      sql`SELECT 1 FROM ${sql.identifier(table_name)} WHERE ${sql.identifier(column_name)}::text = ${value} LIMIT 1`,
    );
    if (found.length > 0) hits.push(`${table_name}.${column_name}`);
  }
  return hits;
}

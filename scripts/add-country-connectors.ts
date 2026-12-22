import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";

import { COUNTRY_CONNECTOR_HIGHWAY_TYPES } from "../src/server/coverage/coverage-rules";
import { createDatabase } from "../src/server/db/client";
import { createOverpassClient, SLOTS_PER_INSTANCE } from "../src/server/osm/overpass-client";
import { addConnectorWays } from "../src/server/repositories/area-repository";

/** Failures in a row that mean Overpass refuses this machine for now: stop rather than fail every city left. */
const MAX_FAILURES_IN_A_ROW = 8;

type City = { osmRelationId: number; name: string; west: number; south: number; east: number; north: number };

/**
 * Gives cities imported before ADR 0100 their farm tracks and untyped roads, without importing them again: one small
 * Overpass question per city. Connectors never count, so no runner's figure moves, and cities stay ready throughout.
 * Safe to stop and run again. Usage: pnpm osm:add-country-connectors [osmRelationId...]
 */
async function main() {
  const connectionUrl = process.env.DATABASE_URL;
  if (!connectionUrl) throw new Error("DATABASE_URL is not set");
  const only = process.argv.slice(2).map(Number);
  if (only.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new Error("Expected OSM relation ids");

  const database = createDatabase(connectionUrl);
  const overpass = createOverpassClient();
  // Per database: a city done in the local one is not done in production.
  const doneFile = join(tmpdir(), `cityfil-country-connectors-${new URL(connectionUrl).hostname}.json`);
  const done = new Set<number>(existsSync(doneFile) ? (JSON.parse(readFileSync(doneFile, "utf8")) as number[]) : []);
  try {
    // Where runners are first.
    const cities = await database.execute<City>(sql`
      SELECT osm_relation_id::float8 AS "osmRelationId", name,
             ST_XMin(boundary) AS west, ST_YMin(boundary) AS south, ST_XMax(boundary) AS east, ST_YMax(boundary) AS north
      FROM areas
      WHERE street_length_meters > 0 AND streets_archived_at IS NULL
      ORDER BY (SELECT count(*) FROM user_cities WHERE user_cities.osm_relation_id = areas.osm_relation_id) DESC
    `);
    const queue = cities.filter(({ osmRelationId }) =>
      only.length > 0 ? only.includes(osmRelationId) : !done.has(osmRelationId),
    );
    console.log(`${cities.length} cities, ${queue.length} to go`);
    let added = 0;
    let failed = 0;
    let failuresInARow = 0;
    async function worker() {
      for (let city = queue.shift(); city && failuresInARow < MAX_FAILURES_IN_A_ROW; city = queue.shift()) {
        try {
          const ways = await overpass.fetchStreetsInBox(city, COUNTRY_CONNECTOR_HIGHWAY_TYPES);
          const segments = await addConnectorWays(database, city.osmRelationId, ways);
          added += segments;
          failuresInARow = 0;
          done.add(city.osmRelationId);
          writeFileSync(doneFile, JSON.stringify([...done]));
          console.log(`${city.name}: ${segments} segments from ${ways.length} ways around it`);
        } catch (error) {
          failed += 1;
          failuresInARow += 1;
          console.error(`${city.name}: ${error instanceof Error ? error.message : String(error)} (run again later)`);
        }
      }
    }
    await Promise.all(Array.from({ length: SLOTS_PER_INSTANCE }, worker));
    console.log(`Done: ${added} segments added, ${failed} cities failed, ${queue.length} not tried`);
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

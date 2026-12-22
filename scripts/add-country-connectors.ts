import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { sql } from "drizzle-orm";

import { COUNTRY_CONNECTOR_HIGHWAY_TYPES } from "../src/server/coverage/coverage-rules";
import { createDatabase } from "../src/server/db/client";
import { createOverpassClient, SLOTS_PER_INSTANCE } from "../src/server/osm/overpass-client";
import { createStreetCellStore } from "../src/server/osm/street-cells";
import { addConnectorWays, type TileBox } from "../src/server/repositories/area-repository";

/** Failures in a row that mean Overpass refuses this machine for now: stop rather than fail every city left. */
const MAX_FAILURES_IN_A_ROW = 8;

type City = { osmRelationId: number; name: string; west: number; south: number; east: number; north: number };

const waysFromOverpass = () => {
  const overpass = createOverpassClient();
  return (box: TileBox) => overpass.fetchStreetsInBox(box, COUNTRY_CONNECTOR_HIGHWAY_TYPES);
};

const waysFromCells = (directory: string) => {
  const cells = createStreetCellStore({
    get: async (key) => {
      const file = join(directory, key);
      return existsSync(file) ? new Response(new Uint8Array(readFileSync(file))) : null;
    },
  });
  const highways = new Set<string>(COUNTRY_CONNECTOR_HIGHWAY_TYPES);
  return async (box: TileBox) => {
    const streets = await cells.fetchStreetsInBox(box);
    if (!streets) throw new Error("reaches outside the cells built");
    return streets.filter((street) => highways.has(street.highway));
  };
};

/**
 * Gives cities imported before ADR 0100 their farm tracks and untyped roads, without importing them again: one small
 * Overpass question per city. Connectors never count, so no runner's figure moves, and cities stay ready throughout.
 * Safe to stop and run again. Usage: pnpm osm:add-country-connectors [--cells <out-dir>] [osmRelationId...]
 * With `--cells`, the ways are read from cells built on this machine (`osm:build-street-cells`) instead of Overpass;
 * a city that reaches outside them is reported and left for a run without it.
 */
async function main() {
  const connectionUrl = process.env.DATABASE_URL;
  if (!connectionUrl) throw new Error("DATABASE_URL is not set");
  const { values, positionals } = parseArgs({ options: { cells: { type: "string" } }, allowPositionals: true });
  const only = positionals.map(Number);
  if (only.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new Error("Expected OSM relation ids");

  const database = createDatabase(connectionUrl);
  const fetchWays = values.cells ? waysFromCells(resolve(values.cells)) : waysFromOverpass();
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
    const canGoOn = () => values.cells != null || failuresInARow < MAX_FAILURES_IN_A_ROW;
    async function worker() {
      while (canGoOn()) {
        const city = queue.shift();
        if (!city) return;
        try {
          const ways = await fetchWays(city);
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

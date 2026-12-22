// Builds the street cells of a region from its OpenStreetMap extract (ADR 0087), with the DuckDB CLI:
//   tsx scripts/build-street-cells.ts <region.osm.pbf> <region.poly> <out-dir>
// Writes <out-dir>/osm-cells/<x>/<y>.json.gz for every 0.1° cell wholly inside the region, empty cells included,
// ready to be copied to the bucket as they are.
import { execFileSync } from "node:child_process";
import { createReadStream, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";

import { PLAN_HIGHWAY_TYPES } from "@/server/coverage/coverage-rules";
import { DUPLICATE_FOOTWAY_TYPES } from "@/server/osm/overpass-client";
import { boxInsideOutline, parsePolyFile } from "@/server/osm/region-outline";
import { encodeStreetCell, POSITION_SCALE, streetCellKey, type StreetCellRow } from "@/server/osm/street-cells";
import { IMPORT_TILE_DEGREES, tileBox } from "@/server/repositories/area-repository";

const [pbf, poly, out] = process.argv.slice(2).map((path) => resolve(path));
if (!pbf || !poly || !out) throw new Error("usage: build-street-cells <region.osm.pbf> <region.poly> <out-dir>");

const list = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");
const quoted = (path: string) => `'${path.replaceAll("'", "''")}'`;
const rowsFile = join(out, "cells.ndjson");
const degrees = IMPORT_TILE_DEGREES;
/** A cell's side in stored position units. */
const cellUnits = Math.round(degrees * POSITION_SCALE);
const databaseFile = join(out, "build.duckdb");

// The filter of the Overpass street question (`STREET_FILTER`), on the extract's tags.
const sql = `
.bail on
LOAD spatial;
SET preserve_insertion_order = false;
-- A country outgrows memory: tables live in the database file, and spill goes beside it, not in the working directory.
SET memory_limit = '5GB';
-- Each thread holds its own share of a join: with farm tracks (ADR 0100), France no longer fits with one per core.
SET threads = 4;
SET temp_directory = ${quoted(join(out, "duckdb-tmp"))};
CREATE TABLE ways AS
  SELECT id, tags['name'] AS name, tags['highway'] AS highway, refs
  FROM ST_ReadOSM(${quoted(pbf)})
  WHERE kind = 'way'
    AND tags['highway'] IN (${list(PLAN_HIGHWAY_TYPES)})
    AND coalesce(tags['area'], '') <> 'yes'
    AND coalesce(tags['access'], '') NOT IN ('private', 'no')
    AND coalesce(tags['footway'], '') NOT IN (${list(DUPLICATE_FOOTWAY_TYPES)});
CREATE TABLE way_nodes AS
  SELECT id AS way_id, UNNEST(refs) AS node_id, UNNEST(generate_series(1, len(refs)))::INTEGER AS position FROM ways;
ALTER TABLE ways DROP COLUMN refs;
CREATE TABLE wanted AS SELECT DISTINCT node_id AS id FROM way_nodes;
-- Positions as OSM stores them, integers at the 7th decimal: half the room of two doubles.
-- DuckDB guesses an extract holds one row and hashes all of it, 10 GB for France: hash the wanted ids instead.
SET disabled_optimizers = 'join_order,build_side_probe_side';
CREATE TABLE nodes AS
  SELECT n.id, round(n.lon * ${POSITION_SCALE})::INTEGER AS x, round(n.lat * ${POSITION_SCALE})::INTEGER AS y
  FROM ST_ReadOSM(${quoted(pbf)}) n SEMI JOIN wanted USING (id)
  WHERE n.kind = 'node';
DROP TABLE wanted;
RESET disabled_optimizers;
CREATE TABLE lines AS
  SELECT wn.way_id AS id, list([n.x, n.y] ORDER BY wn.position) AS coordinates,
    count(n.id) = count(*) AS whole, min(n.x) AS west, max(n.x) AS east, min(n.y) AS south, max(n.y) AS north
  FROM way_nodes wn LEFT JOIN nodes n ON n.id = wn.node_id
  GROUP BY wn.way_id;
DROP TABLE way_nodes;
DROP TABLE nodes;
COPY (
  SELECT x, y, id, w.name, w.highway, coordinates
  FROM lines JOIN ways w USING (id),
    LATERAL (SELECT UNNEST(range(floor(west / ${cellUnits})::INT, floor(east / ${cellUnits})::INT + 1)) AS x),
    LATERAL (SELECT UNNEST(range(floor(south / ${cellUnits})::INT, floor(north / ${cellUnits})::INT + 1)) AS y)
  WHERE whole AND len(coordinates) >= 2
  ORDER BY x, y, id
) TO ${quoted(rowsFile)} (FORMAT json);
`;

mkdirSync(out, { recursive: true });
const started = performance.now();
rmSync(databaseFile, { force: true });
// What an earlier build sent to the bucket says nothing of this one.
rmSync(join(out, "osm-cells", "sent.txt"), { force: true });
execFileSync("duckdb", ["-no-agent", databaseFile], { input: sql, stdio: ["pipe", "inherit", "inherit"] });
console.log(`extract read in ${Math.round((performance.now() - started) / 1000)} s`);

const outline = parsePolyFile(readFileSync(poly, "utf8"));
const points = outline.flat();
const range = (values: number[]) => [
  Math.floor(Math.min(...values) / degrees),
  Math.floor(Math.max(...values) / degrees),
];
const [minX, maxX] = range(points.map(([longitude]) => longitude));
const [minY, maxY] = range(points.map(([, latitude]) => latitude));
const inside = new Set<string>();
for (let x = minX!; x <= maxX!; x++)
  for (let y = minY!; y <= maxY!; y++) if (boxInsideOutline(tileBox(x, y, degrees), outline)) inside.add(`${x}:${y}`);

type Row = { x: number; y: number; id: number; name: string | null; highway: string; coordinates: [number, number][] };
let bytes = 0;
const write = (key: string, rows: StreetCellRow[]) => {
  const [x, y] = key.split(":").map(Number);
  const file = join(out, streetCellKey(x!, y!));
  mkdirSync(dirname(file), { recursive: true });
  const encoded = encodeStreetCell(rows);
  writeFileSync(file, encoded);
  bytes += encoded.length;
  inside.delete(key);
};

async function writeCells() {
  let current = "";
  let rows: StreetCellRow[] = [];
  const cells = inside.size;
  for await (const line of createInterface({ input: createReadStream(rowsFile) })) {
    const row = JSON.parse(line) as Row;
    const key = `${row.x}:${row.y}`;
    if (key !== current) {
      if (inside.has(current)) write(current, rows);
      current = key;
      rows = [];
    }
    rows.push([
      row.id,
      row.name,
      row.highway,
      row.coordinates.map(([x, y]): [number, number] => [x / POSITION_SCALE, y / POSITION_SCALE]),
    ]);
  }
  if (inside.has(current)) write(current, rows);
  // A cell inside the region with no street is built too: missing would send it to Overpass.
  for (const key of [...inside]) write(key, []);
  rmSync(rowsFile);
  rmSync(join(out, "duckdb-tmp"), { recursive: true, force: true });
  rmSync(databaseFile, { force: true });
  console.log(
    `${cells} cells, ${(bytes / 1e6).toFixed(1)} MB, in ${Math.round((performance.now() - started) / 1000)} s`,
  );
}

writeCells().catch((error) => {
  console.error(error);
  process.exit(1);
});

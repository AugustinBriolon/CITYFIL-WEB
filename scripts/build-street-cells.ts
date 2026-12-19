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
import { encodeStreetCell, streetCellKey, type StreetCellRow } from "@/server/osm/street-cells";
import { IMPORT_TILE_DEGREES, tileBox } from "@/server/repositories/area-repository";

const [pbf, poly, out] = process.argv.slice(2).map((path) => resolve(path));
if (!pbf || !poly || !out) throw new Error("usage: build-street-cells <region.osm.pbf> <region.poly> <out-dir>");

const list = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");
const quoted = (path: string) => `'${path.replaceAll("'", "''")}'`;
const rowsFile = join(out, "cells.ndjson");
const degrees = IMPORT_TILE_DEGREES;

// The filter of the Overpass street question (`STREET_FILTER`), on the extract's tags.
const sql = `
LOAD spatial;
SET preserve_insertion_order = false;
CREATE TEMP TABLE ways AS
  SELECT id, tags['name'] AS name, tags['highway'] AS highway, refs
  FROM ST_ReadOSM(${quoted(pbf)})
  WHERE kind = 'way'
    AND tags['highway'] IN (${list(PLAN_HIGHWAY_TYPES)})
    AND coalesce(tags['area'], '') <> 'yes'
    AND coalesce(tags['access'], '') NOT IN ('private', 'no')
    AND coalesce(tags['footway'], '') NOT IN (${list(DUPLICATE_FOOTWAY_TYPES)});
CREATE TEMP TABLE way_nodes AS
  SELECT id AS way_id, UNNEST(refs) AS node_id, UNNEST(generate_series(1, len(refs))) AS position FROM ways;
CREATE TEMP TABLE nodes AS
  SELECT id, lon, lat FROM ST_ReadOSM(${quoted(pbf)})
  WHERE kind = 'node' AND id IN (SELECT node_id FROM way_nodes);
CREATE TEMP TABLE lines AS
  SELECT w.id, any_value(w.name) AS name, any_value(w.highway) AS highway,
    list([round(n.lon, 7), round(n.lat, 7)] ORDER BY wn.position) AS coordinates,
    count(n.id) = any_value(len(w.refs)) AS whole,
    min(n.lon) AS west, max(n.lon) AS east, min(n.lat) AS south, max(n.lat) AS north
  FROM ways w JOIN way_nodes wn ON wn.way_id = w.id JOIN nodes n ON n.id = wn.node_id
  GROUP BY w.id;
COPY (
  SELECT x, y, id, name, highway, coordinates
  FROM lines,
    LATERAL (SELECT UNNEST(range(floor(west / ${degrees})::INT, floor(east / ${degrees})::INT + 1)) AS x),
    LATERAL (SELECT UNNEST(range(floor(south / ${degrees})::INT, floor(north / ${degrees})::INT + 1)) AS y)
  WHERE whole AND len(coordinates) >= 2
  ORDER BY x, y, id
) TO ${quoted(rowsFile)} (FORMAT json);
`;

mkdirSync(out, { recursive: true });
const started = performance.now();
execFileSync("duckdb", ["-no-agent"], { input: sql, stdio: ["pipe", "inherit", "inherit"] });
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
    rows.push([row.id, row.name, row.highway, row.coordinates]);
  }
  if (inside.has(current)) write(current, rows);
  // A cell inside the region with no street is built too: missing would send it to Overpass.
  for (const key of [...inside]) write(key, []);
  rmSync(rowsFile);
  console.log(
    `${cells} cells, ${(bytes / 1e6).toFixed(1)} MB, in ${Math.round((performance.now() - started) / 1000)} s`,
  );
}

writeCells().catch((error) => {
  console.error(error);
  process.exit(1);
});

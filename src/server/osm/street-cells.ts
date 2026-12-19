import { gunzipSync, gzipSync } from "node:zlib";

import { forEachInLanes } from "@/lib/in-lanes";
import { countsForCoverage } from "@/server/coverage/coverage-rules";
import type { OverpassClient } from "@/server/osm/overpass-client";
import { IMPORT_TILE_DEGREES, type AreaStreet, type TileBox } from "@/server/repositories/area-repository";
import type { StreetBucket } from "@/server/streets/bound-city-street-files";

/** One way of a cell: OSM id, name, highway, [longitude, latitude] positions. */
export type StreetCellRow = [osmWayId: number, name: string | null, highway: string, coordinates: [number, number][]];

/**
 * The streets Overpass would answer for a 0.1° cell, built ahead from an OpenStreetMap extract and kept in the
 * bucket (ADR 0087): one object read instead of a question to a public instance that takes 4 to 45 s, or refuses.
 */
export const streetCellKey = (x: number, y: number) => `osm-cells/${x}/${y}.bin.gz`;

/** OSM stores positions to the 7th decimal: as integers they come back exactly. */
export const POSITION_SCALE = 1e7;

/**
 * A cell in bytes (ADR 0087): the names and highway types once each, then every way by id, as the step from the last
 * id, the indexes of its name and type, and its positions as steps from the previous position, all as varints. A
 * third lighter than the same steps in JSON, and read 2.5 times faster.
 */
export function encodeStreetCell(rows: readonly StreetCellRow[]): Uint8Array {
  const ways = [...rows].sort((a, b) => a[0] - b[0]);
  const names = [...new Set(ways.flatMap(([, name]) => (name === null ? [] : [name])))];
  const highways = [...new Set(ways.map(([, , highway]) => highway))];
  const nameIndex = new Map(names.map((name, index) => [name, index + 1]));
  const highwayIndex = new Map(highways.map((highway, index) => [highway, index]));
  const bytes: number[] = [];
  const unsigned = (value: number) => {
    for (; value >= 128; value = Math.floor(value / 128)) bytes.push((value % 128) + 128);
    bytes.push(value);
  };
  const signed = (value: number) => unsigned(value >= 0 ? value * 2 : -value * 2 - 1);
  const text = (value: string) => {
    const encoded = new TextEncoder().encode(value);
    unsigned(encoded.length);
    bytes.push(...encoded);
  };
  unsigned(names.length);
  names.forEach(text);
  unsigned(highways.length);
  highways.forEach(text);
  unsigned(ways.length);
  let [lastId, lastX, lastY] = [0, 0, 0];
  for (const [osmWayId, name, highway, coordinates] of ways) {
    unsigned(osmWayId - lastId);
    unsigned(name === null ? 0 : nameIndex.get(name)!);
    unsigned(highwayIndex.get(highway)!);
    unsigned(coordinates.length);
    for (const [longitude, latitude] of coordinates) {
      const [x, y] = [Math.round(longitude * POSITION_SCALE), Math.round(latitude * POSITION_SCALE)];
      signed(x - lastX);
      signed(y - lastY);
      [lastX, lastY] = [x, y];
    }
    lastId = osmWayId;
  }
  return gzipSync(Uint8Array.from(bytes));
}

/** The ways of a cell, by id. Throws on bytes the builder could not have written. */
export function decodeStreetCell(compressed: Uint8Array): StreetCellRow[] {
  const bytes = gunzipSync(compressed);
  let at = 0;
  const unsigned = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (at >= bytes.length || scale > 2 ** 49) throw new Error("Malformed street cell");
      const byte = bytes[at++]!;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  const signed = () => {
    const value = unsigned();
    return value % 2 === 1 ? -(value + 1) / 2 : value / 2;
  };
  /** A count can be no larger than the bytes left to hold what it counts. */
  const count = () => {
    const value = unsigned();
    if (value > bytes.length - at) throw new Error("Malformed street cell");
    return value;
  };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const text = () => {
    const length = count();
    at += length;
    return decoder.decode(bytes.subarray(at - length, at));
  };
  const table = (): string[] => Array.from({ length: count() }, text);
  const names = table();
  const highways = table();
  const ways: StreetCellRow[] = new Array(count());
  let [id, x, y] = [0, 0, 0];
  for (let index = 0; index < ways.length; index++) {
    id += unsigned();
    const nameIndex = unsigned();
    const highway = highways[unsigned()];
    const length = count();
    if (highway === undefined || nameIndex > names.length || length < 2) throw new Error("Malformed street cell");
    const coordinates: [number, number][] = new Array(length);
    for (let point = 0; point < length; point++) {
      x += signed();
      y += signed();
      coordinates[point] = [x / POSITION_SCALE, y / POSITION_SCALE];
    }
    ways[index] = [id, nameIndex === 0 ? null : names[nameIndex - 1]!, highway, coordinates];
  }
  if (at !== bytes.length) throw new Error("Malformed street cell");
  return ways;
}

/** Cells of the 0.1° grid a box reaches into. A box edge on a cell edge does not reach the cell beyond. */
export function cellsCovering(box: TileBox, degrees: number = IMPORT_TILE_DEGREES): { x: number; y: number }[] {
  const nudge = 1e-9;
  const cells = [];
  for (let x = Math.floor(box.west / degrees + nudge); x < Math.ceil(box.east / degrees - nudge); x++) {
    for (let y = Math.floor(box.south / degrees + nudge); y < Math.ceil(box.north / degrees - nudge); y++) {
      cells.push({ x, y });
    }
  }
  return cells;
}

/** Cells read at once for one box. */
const CELLS_IN_FLIGHT = 16;

export type StreetCellStore = {
  /** The streets reaching into the box, or null when a cell it covers was never built. */
  fetchStreetsInBox: (box: TileBox) => Promise<AreaStreet[] | null>;
};

export function createStreetCellStore(bucket: Pick<StreetBucket, "get">): StreetCellStore {
  return {
    async fetchStreetsInBox(box) {
      const streets = new Map<number, AreaStreet>();
      let missing = false;
      await forEachInLanes(cellsCovering(box), CELLS_IN_FLIGHT, async ({ x, y }) => {
        if (missing) return;
        const file = await bucket.get(streetCellKey(x, y));
        if (!file) {
          missing = true;
          return;
        }
        for (const [osmWayId, name, highway, coordinates] of decodeStreetCell(new Uint8Array(await file.arrayBuffer())))
          streets.set(osmWayId, {
            osmWayId,
            name,
            highway,
            countsForCoverage: countsForCoverage(highway),
            coordinates,
          });
      });
      return missing ? null : [...streets.values()];
    },
  };
}

/**
 * Overpass, with its street question answered from the cells first. A cell not built, or a store that fails, sends
 * the box to Overpass as before: the cells only ever make an import faster.
 */
export function withStreetCells<T extends Pick<OverpassClient, "fetchStreetsInBox">>(
  overpass: T,
  cells: StreetCellStore,
): T {
  return {
    ...overpass,
    async fetchStreetsInBox(box: TileBox) {
      const started = Date.now();
      const fromCells = await cells.fetchStreetsInBox(box).catch((error: unknown) => {
        console.warn("Street cells unreadable, asking Overpass", error);
        return null;
      });
      // Which source answered, and how fast: the only trace of it once an import's cells are gone.
      const where = JSON.stringify(box);
      if (fromCells) {
        console.info(`Street cells read: ${fromCells.length} ways in ${Date.now() - started} ms for ${where}`);
        return fromCells;
      }
      console.info(`Street cells missing, asking Overpass for ${where}`);
      return overpass.fetchStreetsInBox(box);
    },
  };
}

import { gunzipSync, gzipSync } from "node:zlib";

import { forEachInLanes } from "@/lib/in-lanes";
import { countsForCoverage } from "@/server/coverage/coverage-rules";
import type { OverpassClient } from "@/server/osm/overpass-client";
import { IMPORT_TILE_DEGREES, type AreaStreet, type TileBox } from "@/server/repositories/area-repository";
import type { StreetBucket } from "@/server/streets/bound-city-street-files";

/**
 * The streets Overpass would answer for a 0.1° cell, built ahead from an OpenStreetMap extract and kept in the
 * bucket (ADR 0087): one object read instead of a question to a public instance that takes 4 to 45 s, or refuses.
 */
/** One way of a cell: OSM id, name, highway, [longitude, latitude] positions. */
export type StreetCellRow = [osmWayId: number, name: string | null, highway: string, coordinates: [number, number][]];

export const streetCellKey = (x: number, y: number) => `osm-cells/${x}/${y}.json.gz`;

/** OSM stores positions to the 7th decimal: as integers, each one a step from the last, a cell reads 4× faster. */
const SCALE = 1e7;

export function encodeStreetCell(rows: readonly StreetCellRow[]): Uint8Array {
  return gzipSync(
    JSON.stringify(
      rows.map(([osmWayId, name, highway, coordinates]) => {
        const steps: number[] = [];
        let [lastX, lastY] = [0, 0];
        for (const [longitude, latitude] of coordinates) {
          const [x, y] = [Math.round(longitude * SCALE), Math.round(latitude * SCALE)];
          steps.push(x - lastX, y - lastY);
          [lastX, lastY] = [x, y];
        }
        return [osmWayId, name, highway, steps];
      }),
    ),
  );
}

export function decodeStreetCell(bytes: Uint8Array): StreetCellRow[] {
  const rows: unknown = JSON.parse(gunzipSync(bytes).toString("utf8"));
  if (!Array.isArray(rows)) throw new Error("Street cell is not a list");
  return rows.map((row: unknown) => {
    const [osmWayId, name, highway, steps] = Array.isArray(row) ? row : [];
    if (
      !Number.isSafeInteger(osmWayId) ||
      (name !== null && typeof name !== "string") ||
      typeof highway !== "string" ||
      !Array.isArray(steps) ||
      steps.length < 4 ||
      steps.length % 2 !== 0
    )
      throw new Error("Malformed street cell row");
    const coordinates: [number, number][] = [];
    let [x, y] = [0, 0];
    for (let at = 0; at < steps.length; at += 2) {
      const [stepX, stepY]: unknown[] = [steps[at], steps[at + 1]];
      if (!Number.isSafeInteger(stepX) || !Number.isSafeInteger(stepY)) throw new Error("Malformed street cell step");
      x += stepX as number;
      y += stepY as number;
      coordinates.push([x / SCALE, y / SCALE]);
    }
    return [osmWayId, name, highway, coordinates];
  });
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
      const fromCells = await cells.fetchStreetsInBox(box).catch((error: unknown) => {
        console.warn("Street cells unreadable, asking Overpass", error);
        return null;
      });
      return fromCells ?? overpass.fetchStreetsInBox(box);
    },
  };
}

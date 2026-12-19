import { describe, expect, it, vi } from "vitest";

import { forAll } from "@tests/property";

import {
  boxWithin,
  fitsOneCell,
  IMPORT_TILE_DEGREES,
  tileBox,
  type ImportTile,
  type TileBox,
} from "@/server/repositories/area-repository";

import { createCityTileImportService } from "./city-tile-import-service";

const BOUNDARY = {
  osmRelationId: 1,
  name: "Ville",
  adminLevel: 8,
  boundaryLines: [],
  inseeCode: null,
  countryCode: null,
};

function harness(extent: TileBox | null, cells: Array<[x: number, y: number]>) {
  const pending: ImportTile[] = cells.map(([x, y]) => ({ x, y, priority: 0, box: tileBox(x, y, IMPORT_TILE_DEGREES) }));
  const asked: TileBox[] = [];
  const imported: ImportTile[] = [];
  /** What happened, in order: "ask x:y" and "store x:y". */
  const events: string[] = [];
  const service = createCityTileImportService({
    overpass: {
      fetchBoundary: vi.fn(async () => BOUNDARY),
      fetchStreetsInBox: vi.fn(async (box: TileBox) => {
        asked.push(box);
        events.push(`ask ${Math.round(box.west * 100) / 100}`);
        return [];
      }),
    },
    areas: {
      hasImportTiles: vi.fn(async () => true),
      startTiledImport: vi.fn(async () => pending.length),
      importExtent: vi.fn(async () => extent),
      nextImportTile: vi.fn(async (_id: number, ahead = 0) => pending[ahead] ?? null),
      importTile: vi.fn(async (_id, tile) => {
        imported.push(tile);
        events.push(`store ${tile.x}:${tile.y}`);
        pending.shift();
        return 0;
      }),
      finishTiledImport: vi.fn(async () => ({ segmentCount: 0, streetLengthMeters: 0 })),
    },
    coverage: { markActivitiesPendingInBox: vi.fn(async () => 0), matchPendingActivities: vi.fn(async () => 0) },
  });
  return { service, asked, imported, events };
}

describe("tiled city import", () => {
  it("asks once for a city no larger than a cell, however many cells it straddles", async () => {
    // A commune on the corner of four cells.
    const extent = { west: 2.28, south: 48.89, east: 2.31, north: 48.92 };
    const { service, asked, imported } = harness(extent, [
      [22, 488],
      [23, 488],
      [22, 489],
      [23, 489],
    ]);

    const progress = await service.advance(1, () => false);

    expect(progress).toEqual({ done: true, tilesImported: 4 });
    expect(asked).toEqual([extent]);
    expect(imported).toHaveLength(4);
  });

  it("asks each cell of a larger city only for the part the city reaches into", async () => {
    const extent = { west: 4.77, south: 45.7, east: 4.9, north: 45.81 };
    const { service, asked } = harness(extent, [
      [47, 457],
      [48, 457],
    ]);

    await service.advance(1, () => false);

    expect(asked).toEqual([
      boxWithin(tileBox(47, 457, IMPORT_TILE_DEGREES), extent),
      boxWithin(tileBox(48, 457, IMPORT_TILE_DEGREES), extent),
    ]);
    expect(asked[0]!.west).toBe(4.77);
  });

  it("asks for the cell after this one before this one is stored, and never further ahead", async () => {
    const extent = { west: 5.2, south: 43.1, east: 5.6, north: 43.2 };
    const { service, events } = harness(extent, [
      [52, 431],
      [53, 431],
      [54, 431],
    ]);

    await service.advance(1, () => false);

    expect(events).toEqual(["ask 5.2", "ask 5.3", "store 52:431", "ask 5.4", "store 53:431", "store 54:431"]);
  });

  it("asks for the whole cell when the city's extent is unknown", async () => {
    const { service, asked } = harness(null, [[22, 488]]);

    await service.advance(1, () => false);

    expect(asked).toEqual([tileBox(22, 488, IMPORT_TILE_DEGREES)]);
  });

  it("fetches a small city again after a cut-off, for the cells still to come", async () => {
    const extent = { west: 2.28, south: 48.89, east: 2.31, north: 48.92 };
    const { service, asked } = harness(extent, [
      [22, 488],
      [23, 488],
    ]);

    expect(await service.advance(1, () => true)).toEqual({ done: false, tilesImported: 1 });
    expect(await service.advance(1, () => false)).toEqual({ done: true, tilesImported: 1 });
    expect(asked).toEqual([extent, extent]);
  });
});

describe("import boxes", () => {
  // Nothing of the city is lost by asking for less: what is asked still holds every part of the city in the cell.
  it("keep every point of the city that lies in the cell", () => {
    forAll(
      300,
      (random) => {
        const west = random.float(-5, 9);
        const south = random.float(41, 51);
        const extent = { west, south, east: west + random.float(0.001, 0.5), north: south + random.float(0.001, 0.5) };
        const point = { lng: random.float(extent.west, extent.east), lat: random.float(extent.south, extent.north) };
        return { extent, point };
      },
      ({ extent, point }) => {
        const cell = tileBox(
          Math.floor(point.lng / IMPORT_TILE_DEGREES),
          Math.floor(point.lat / IMPORT_TILE_DEGREES),
          IMPORT_TILE_DEGREES,
        );
        const asked = fitsOneCell(extent) ? extent : boxWithin(cell, extent);
        expect(point.lng).toBeGreaterThanOrEqual(asked.west);
        expect(point.lng).toBeLessThanOrEqual(asked.east);
        expect(point.lat).toBeGreaterThanOrEqual(asked.south);
        expect(point.lat).toBeLessThanOrEqual(asked.north);
        // And never more than a cell's worth is asked of Overpass at once.
        expect(asked.east - asked.west).toBeLessThanOrEqual(IMPORT_TILE_DEGREES + 1e-9);
        expect(asked.north - asked.south).toBeLessThanOrEqual(IMPORT_TILE_DEGREES + 1e-9);
      },
    );
  });
});

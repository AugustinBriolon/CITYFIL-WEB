import { describe, expect, it, vi } from "vitest";

import { forAll } from "@tests/property";

import {
  boxWithin,
  IMPORT_TILE_DEGREES,
  tileBox,
  type AreaStreet,
  type ImportTile,
  type TileBox,
} from "@/server/repositories/area-repository";

import {
  createCityTileImportService,
  FETCHES_IN_FLIGHT,
  MAX_FETCH_BLOCKS,
  planFetchBlocks,
  splitFetchBlock,
  streetsInBox,
} from "./city-tile-import-service";

const BOUNDARY = {
  osmRelationId: 1,
  name: "Ville",
  adminLevel: 8,
  boundaryLines: [],
  inseeCode: null,
  countryCode: null,
};

const cell = (x: number, y: number, priority = 0): ImportTile => ({
  x,
  y,
  priority,
  box: tileBox(x, y, IMPORT_TILE_DEGREES),
});

/** Every cell of a `columns` × `rows` rectangle whose south-west cell is (x, y). */
function grid(x: number, y: number, columns: number, rows: number): ImportTile[] {
  return Array.from({ length: columns * rows }, (_, index) =>
    cell(x + (index % columns), y + Math.floor(index / columns)),
  );
}

const street = (osmWayId: number, coordinates: AreaStreet["coordinates"]): AreaStreet => ({
  osmWayId,
  name: null,
  highway: "residential",
  coordinates,
});

function harness(
  extent: TileBox | null,
  tiles: ImportTile[],
  answer: (box: TileBox) => AreaStreet[] = () => [],
  shouldRefuse: (box: TileBox) => boolean = () => false,
) {
  const pending = [...tiles];
  const asked: TileBox[] = [];
  const stored = new Map<string, number[]>();
  let open = 0;
  let mostOpen = 0;
  const service = createCityTileImportService({
    overpass: {
      fetchBoundary: vi.fn(async () => BOUNDARY),
      fetchStreetsInBox: vi.fn(async (box: TileBox) => {
        asked.push(box);
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        await new Promise((resolve) => setTimeout(resolve, 1));
        open -= 1;
        if (shouldRefuse(box)) throw new Error("Overpass request failed: TimeoutError");
        return answer(box);
      }),
    },
    areas: {
      hasImportTiles: vi.fn(async () => true),
      startTiledImport: vi.fn(async () => pending.length),
      importExtent: vi.fn(async () => extent),
      listImportTiles: vi.fn(async () => [...pending]),
      importTile: vi.fn(async (_id, tile: ImportTile, streets: AreaStreet[]) => {
        stored.set(
          `${tile.x}:${tile.y}`,
          streets.map((each) => each.osmWayId),
        );
        pending.splice(
          pending.findIndex((each) => each.x === tile.x && each.y === tile.y),
          1,
        );
        return streets.length;
      }),
      finishTiledImport: vi.fn(async () => ({ segmentCount: 0, streetLengthMeters: 0 })),
    },
    coverage: { markActivitiesPendingInBox: vi.fn(async () => 0), matchPendingActivities: vi.fn(async () => 0) },
  });
  return { service, asked, stored, mostOpen: () => mostOpen };
}

const area = (box: TileBox) => (box.east - box.west) * (box.north - box.south);

describe("tiled city import", () => {
  it("asks a block Overpass cannot answer again in halves, down to single cells, and stores every cell", async () => {
    const tiles = grid(-560, -90, 50, 53);
    const extent = { west: -56, south: -9, east: -51, north: -3.7 };
    // Only boxes of four cells or fewer get an answer.
    const fourCells = 4 * IMPORT_TILE_DEGREES ** 2 + 1e-9;
    const { service, stored } = harness(
      extent,
      tiles,
      () => [],
      (box) => area(box) > fourCells,
    );

    expect(await service.advance(1, () => false)).toEqual({ done: true, tilesImported: tiles.length });
    expect(stored.size).toBe(tiles.length);
  });

  it("gives up on a single cell Overpass cannot answer, and keeps what it stored", async () => {
    const extent = { west: 4.7, south: 45.7, east: 4.9, north: 45.8 };
    const refused = tileBox(48, 457, IMPORT_TILE_DEGREES);
    const { service, stored } = harness(
      extent,
      grid(47, 457, 2, 1),
      () => [],
      (box) => box.east > refused.west,
    );

    await expect(service.advance(1, () => false)).rejects.toThrow("TimeoutError");
    expect([...stored.keys()]).toEqual(["47:457"]);
  });

  it("splits a block into two halves that share its cells and stay inside the city", () => {
    forAll(
      300,
      (random) => ({ columns: random.int(1, 8), rows: random.int(2, 8) }),
      ({ columns, rows }) => {
        const tiles = grid(10, 20, columns, rows);
        const extent = { west: 1.02, south: 2.02, east: 1.0 + columns * 0.1 - 0.02, north: 2.0 + rows * 0.1 - 0.02 };
        const [first, second] = splitFetchBlock({ box: extent, tiles }, extent);
        expect(first.tiles.length + second.tiles.length).toBe(tiles.length);
        expect(Math.abs(first.tiles.length - second.tiles.length)).toBeLessThanOrEqual(1);
        expect(new Set([...first.tiles, ...second.tiles])).toEqual(new Set(tiles));
        for (const half of [first, second]) {
          expect(half.box.west).toBeGreaterThanOrEqual(extent.west - 1e-9);
          expect(half.box.east).toBeLessThanOrEqual(extent.east + 1e-9);
          expect(area(half.box)).toBeLessThan(area(extent));
        }
      },
    );
  });

  it("asks once for a city no larger than a cell, however many cells it straddles", async () => {
    // A commune on the corner of four cells.
    const extent = { west: 2.28, south: 48.89, east: 2.31, north: 48.92 };
    const { service, asked, stored } = harness(extent, grid(22, 488, 2, 2));

    expect(await service.advance(1, () => false)).toEqual({ done: true, tilesImported: 4 });
    expect(asked).toEqual([extent]);
    expect(stored.size).toBe(4);
  });

  it("asks a vast city in a dozen answers at most, side by side, and stores every cell", async () => {
    // Altamira, in Brazil: 2,650 cells.
    const tiles = grid(-560, -90, 50, 53);
    const extent = { west: -56, south: -9, east: -51, north: -3.7 };
    const { service, asked, stored, mostOpen } = harness(extent, tiles);

    expect(await service.advance(1, () => false)).toEqual({ done: true, tilesImported: tiles.length });
    expect(asked.length).toBeLessThanOrEqual(MAX_FETCH_BLOCKS);
    expect(stored.size).toBe(tiles.length);
    expect(mostOpen()).toBe(Math.min(asked.length, FETCHES_IN_FLIGHT));
  });

  it("gives each cell the streets of the answer that reach into it, and those only", async () => {
    const extent = { west: 4.7, south: 45.7, east: 4.9, north: 45.8 };
    const across = street(1, [
      [4.75, 45.75],
      [4.85, 45.75],
    ]);
    const west = street(2, [
      [4.71, 45.71],
      [4.72, 45.72],
    ]);
    const { service, stored } = harness(extent, grid(47, 457, 2, 1), () => [across, west]);

    await service.advance(1, () => false);

    expect(stored.get("47:457")).toEqual([1, 2]);
    expect(stored.get("48:457")).toEqual([1]);
  });

  it("asks for whole cells when the city's extent is unknown", async () => {
    const { service, asked } = harness(null, [cell(22, 488)]);

    await service.advance(1, () => false);

    expect(asked).toEqual([tileBox(22, 488, IMPORT_TILE_DEGREES)]);
  });

  it("asks nothing more once out of time, keeps what it stored, and resumes at the cells still to come", async () => {
    const extent = { west: 0, south: 0, east: 10, north: 10 };
    const tiles = grid(0, 0, 100, 100);
    const { service, asked, stored } = harness(extent, tiles);
    let calls = 0;

    const first = await service.advance(1, () => ++calls > FETCHES_IN_FLIGHT - 1);
    expect(first.done).toBe(false);
    expect(asked).toHaveLength(FETCHES_IN_FLIGHT);
    expect(stored.size).toBe(first.tilesImported);

    const second = await service.advance(1, () => false);
    expect(second.done).toBe(true);
    expect(stored.size).toBe(tiles.length);
  });

  it("moves on by one answer a call even with no time at all", async () => {
    const tiles = grid(0, 0, 100, 100);
    const { service, stored } = harness({ west: 0, south: 0, east: 10, north: 10 }, tiles);

    for (;;) {
      const before = stored.size;
      const progress = await service.advance(1, () => true);
      if (progress.done) break;
      expect(stored.size).toBeGreaterThan(before);
    }

    expect(stored.size).toBe(tiles.length);
  });
});

describe("planFetchBlocks", () => {
  it("puts every cell in exactly one block, within the block's box, in a dozen blocks at most", () => {
    forAll(
      300,
      (random) => {
        const x = random.int(-1800, 1700);
        const y = random.int(-900, 800);
        const tiles = grid(x, y, random.int(1, 60), random.int(1, 60)).filter(() => random.float(0, 1) < 0.8);
        return tiles.length > 0 ? tiles : [cell(x, y)];
      },
      (tiles) => {
        const blocks = planFetchBlocks(tiles, null);
        expect(blocks.length).toBeLessThanOrEqual(MAX_FETCH_BLOCKS);
        const placed = blocks.flatMap((block) => block.tiles);
        expect(placed).toHaveLength(tiles.length);
        expect(new Set(placed).size).toBe(tiles.length);
        const outside = blocks.flatMap((block) =>
          block.tiles.filter(
            ({ box }) =>
              box.west < block.box.west ||
              box.east > block.box.east ||
              box.south < block.box.south ||
              box.north > block.box.north,
          ),
        );
        expect(outside).toEqual([]);
      },
    );
  });

  it("asks a city with few cells one cell at a time, runners' cells first", () => {
    const blocks = planFetchBlocks([cell(1, 1), cell(2, 1, 5), cell(3, 1)], null);

    expect(blocks.map((block) => block.tiles.map((tile) => tile.x))).toEqual([[2], [1], [3]]);
  });

  it("asks a block only for the part of it the city reaches into", () => {
    const extent = { west: 0.05, south: 0.05, east: 0.25, north: 0.08 };

    expect(planFetchBlocks(grid(0, 0, 3, 1), extent).map((block) => block.box)).toEqual([
      boxWithin(tileBox(0, 0, IMPORT_TILE_DEGREES), extent),
      boxWithin(tileBox(1, 0, IMPORT_TILE_DEGREES), extent),
      boxWithin(tileBox(2, 0, IMPORT_TILE_DEGREES), extent),
    ]);
  });
});

describe("streetsInBox", () => {
  // A cell keeps only what crosses it: a street left out is one whose every point lies on one side of its box.
  it("keeps every street with a point in the box, and leaves out only streets wholly to one side", () => {
    forAll(
      300,
      (random) => {
        const box = { west: 2, south: 48, east: 2.1, north: 48.1 };
        const points = Array.from({ length: random.int(2, 6) }, (): [number, number] => [
          random.float(1.9, 2.2),
          random.float(47.9, 48.2),
        ]);
        return { box, points };
      },
      ({ box, points }) => {
        const inside = points.some(
          ([longitude, latitude]) =>
            longitude >= box.west && longitude <= box.east && latitude >= box.south && latitude <= box.north,
        );
        const kept = streetsInBox([street(1, points)], box).length === 1;
        if (inside) expect(kept).toBe(true);
        if (!kept) {
          const allWest = points.every(([longitude]) => longitude < box.west);
          const allEast = points.every(([longitude]) => longitude > box.east);
          const allSouth = points.every(([, latitude]) => latitude < box.south);
          const allNorth = points.every(([, latitude]) => latitude > box.north);
          expect(allWest || allEast || allSouth || allNorth).toBe(true);
        }
      },
    );
  });
});

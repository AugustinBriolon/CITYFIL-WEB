import { createGate, forEachInLanes } from "@/lib/in-lanes";
import { matchInLanes } from "@/server/coverage/match-lanes";
import { SLOTS_PER_INSTANCE, type OverpassClient } from "@/server/osm/overpass-client";
import {
  boxWithin,
  fitsOneCell,
  type AreaRepository,
  type AreaStreet,
  type ImportTile,
  type TileBox,
} from "@/server/repositories/area-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";

export type TileImportProgress = {
  /** Every cell is in and the city is ready (street length stored). */
  done: boolean;
  tilesImported: number;
};

export type CityTileImportService = {
  /**
   * Imports a city's streets until it is complete or `shouldStop` says the invocation is out of time. Safe to call
   * again: it resumes at the cells still to come.
   * With `matchRuns` false, the runs through a finished city are left pending for the caller, who matches them
   * once for every city it imports: neighbouring towns share most of their runs (ADR 0082).
   */
  advance: (osmRelationId: number, shouldStop: () => boolean, matchRuns?: boolean) => Promise<TileImportProgress>;
};

/** Rematch batches after a city's last cell — leftover pending runs continue via the city pipeline. */
export const MATCH_BATCHES_AFTER_IMPORT = 8;

/**
 * Overpass answers a city is asked in, at most, whatever its size: a dozen, so that a commune of 2,650 cells is
 * asked as few times as one of 30, and every answer stays a fraction of the whole (ADR 0085).
 */
export const MAX_FETCH_BLOCKS = 12;
/** Answers awaited at once: the slots of one instance, the others being only there for when it refuses (ADR 0085). */
export const FETCHES_IN_FLIGHT = SLOTS_PER_INSTANCE;
/** Cells stored at once: each holds one of the pool's connections. */
const STORES_IN_FLIGHT = 2;

/** Cells fetched together: one Overpass answer, stored cell by cell. */
export type FetchBlock = { box: TileBox; tiles: ImportTile[] };

/**
 * Groups the cells into squares of `side` cells, the smallest side that makes at most `maxBlocks` squares, and asks
 * each square for the part of it the city reaches into. Runners' cells come first. A city no larger than a cell is
 * asked once, however many cells it straddles (ADR 0081).
 */
export function planFetchBlocks(
  tiles: readonly ImportTile[],
  extent: TileBox | null,
  maxBlocks: number = MAX_FETCH_BLOCKS,
): FetchBlock[] {
  if (tiles.length === 0) return [];
  if (extent && fitsOneCell(extent)) return [{ box: extent, tiles: [...tiles] }];
  // A square holds side² cells at most: any smaller side makes too many squares.
  for (let side = Math.max(1, Math.floor(Math.sqrt(tiles.length / maxBlocks))); ; side++) {
    const squares = new Map<string, ImportTile[]>();
    for (const tile of tiles) {
      const key = `${Math.floor(tile.x / side)}:${Math.floor(tile.y / side)}`;
      const square = squares.get(key);
      if (square) square.push(tile);
      else squares.set(key, [tile]);
    }
    if (squares.size > maxBlocks) continue;
    return [...squares.values()]
      .map((square) => {
        const cells = boundingBox(square.map((tile) => tile.box));
        return { box: extent ? boxWithin(cells, extent) : cells, tiles: square };
      })
      .sort((a, b) => topPriority(b) - topPriority(a));
  }
}

function boundingBox(boxes: readonly TileBox[]): TileBox {
  return {
    west: Math.min(...boxes.map((box) => box.west)),
    south: Math.min(...boxes.map((box) => box.south)),
    east: Math.max(...boxes.map((box) => box.east)),
    north: Math.max(...boxes.map((box) => box.north)),
  };
}

/**
 * The two halves of a block, cut across its longer side, each asked for the part of it the city reaches into. A block
 * Overpass could not answer (out of time or memory) is asked again this way, down to a single cell.
 */
export function splitFetchBlock(block: FetchBlock, extent: TileBox | null): [FetchBlock, FetchBlock] {
  const span = (axis: "x" | "y") =>
    Math.max(...block.tiles.map((tile) => tile[axis])) - Math.min(...block.tiles.map((tile) => tile[axis]));
  const axis = span("x") >= span("y") ? "x" : "y";
  const sorted = [...block.tiles].sort((a, b) => a[axis] - b[axis]);
  const half = (tiles: ImportTile[]): FetchBlock => {
    const cells = boundingBox(tiles.map((tile) => tile.box));
    return { box: extent ? boxWithin(cells, extent) : cells, tiles };
  };
  const middle = Math.ceil(sorted.length / 2);
  return [half(sorted.slice(0, middle)), half(sorted.slice(middle))];
}

const topPriority = (block: FetchBlock) => Math.max(...block.tiles.map((tile) => tile.priority));

/**
 * The streets of an answer that reach into a cell's box. A cell clips what it is given to itself, so a street that
 * misses its box would leave nothing: handing it only these stores the same streets, without clipping the whole
 * answer once per cell.
 */
export function streetsInBox(streets: readonly AreaStreet[], box: TileBox): AreaStreet[] {
  return streets.filter((street) => {
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const [longitude, latitude] of street.coordinates) {
      west = Math.min(west, longitude!);
      east = Math.max(east, longitude!);
      south = Math.min(south, latitude!);
      north = Math.max(north, latitude!);
    }
    return west <= box.east && east >= box.west && south <= box.north && north >= box.south;
  });
}

type Dependencies = {
  overpass: Pick<OverpassClient, "fetchBoundary" | "fetchStreetsInBox">;
  areas: Pick<
    AreaRepository,
    "hasImportTiles" | "startTiledImport" | "importExtent" | "listImportTiles" | "importTile" | "finishTiledImport"
  >;
  coverage: Pick<CoverageRepository, "markActivitiesPendingInBox" | "matchPendingActivities">;
  now?: () => number;
};

/**
 * A city is stored cell by cell (ADR 0024): every step stays small, and a cut-off loses nothing stored. It is not
 * asked of Overpass cell by cell: one cell at a time, a large city took minutes and a vast one hours. Its cells are
 * asked in a dozen squares at most, side by side across the public instances, and each answer is stored in the
 * cells it covers (ADR 0085).
 */
export function createCityTileImportService({
  overpass,
  areas,
  coverage,
  now = Date.now,
}: Dependencies): CityTileImportService {
  return {
    async advance(osmRelationId, shouldStop, matchRuns = true) {
      if (!(await areas.hasImportTiles(osmRelationId))) {
        await areas.startTiledImport(await overpass.fetchBoundary(osmRelationId));
      }

      const extent = await areas.importExtent(osmRelationId);
      const blocks = planFetchBlocks(await areas.listImportTiles(osmRelationId), extent);
      const store = createGate(STORES_IN_FLIGHT);
      let tilesImported = 0;
      let marked = 0;
      let started = 0;
      let stopped = false;

      const fetchAndStore = async (block: FetchBlock): Promise<void> => {
        const asked = now();
        let streets: AreaStreet[];
        try {
          streets = await overpass.fetchStreetsInBox(block.box);
        } catch (error) {
          if (block.tiles.length === 1) throw error;
          // Too heavy for a busy instance: two lighter questions rather than the same one again. The second waits for
          // the next call when out of time; the first is always asked, so the import still moves on.
          const [first, second] = splitFetchBlock(block, extent);
          await fetchAndStore(first);
          if (shouldStop()) stopped = true;
          else await fetchAndStore(second);
          return;
        }
        const fetchMs = Math.round(now() - asked);
        await forEachInLanes(block.tiles, STORES_IN_FLIGHT, (tile) =>
          store(async () => {
            await areas.importTile(osmRelationId, tile, streetsInBox(streets, tile.box), fetchMs);
            tilesImported += 1;
            // Runs matched before this cell arrived found no street here. Only those through the city's part of
            // the cell: the rest of the cell is other towns, whose runs gain nothing from this one (ADR 0082).
            marked += await coverage.markActivitiesPendingInBox(
              osmRelationId,
              extent ? boxWithin(tile.box, extent) : tile.box,
            );
          }),
        );
      };

      await forEachInLanes(blocks, FETCHES_IN_FLIGHT, async (block) => {
        // No new question once out of time, but always the first: every call moves the import on. Answers already
        // asked for are still stored.
        if (started > 0 && shouldStop()) {
          stopped = true;
          return;
        }
        started += 1;
        await fetchAndStore(block);
      });

      if (stopped) {
        if (marked > 0 && matchRuns) await coverage.matchPendingActivities();
        return { done: false, tilesImported };
      }
      await areas.finishTiledImport(osmRelationId);
      if (matchRuns) await matchInLanes(() => coverage.matchPendingActivities(), MATCH_BATCHES_AFTER_IMPORT);
      return { done: true, tilesImported };
    },
  };
}

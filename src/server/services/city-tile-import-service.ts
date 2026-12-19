import { matchInLanes } from "@/server/coverage/match-lanes";
import type { OverpassClient } from "@/server/osm/overpass-client";
import {
  boxWithin,
  fitsOneCell,
  type AreaRepository,
  type AreaStreet,
  type ImportTile,
} from "@/server/repositories/area-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";

export type TileImportProgress = {
  /** Every cell is in and the city is ready (street length stored). */
  done: boolean;
  tilesImported: number;
};

export type CityTileImportService = {
  /**
   * Imports a city's streets one grid cell at a time until it is complete or `shouldStop` says the
   * invocation is out of time. Safe to call again: it resumes at the next cell.
   * With `matchRuns` false, the runs through a finished city are left pending for the caller, who matches them
   * once for every city it imports: neighbouring towns share most of their runs (ADR 0082).
   */
  advance: (osmRelationId: number, shouldStop: () => boolean, matchRuns?: boolean) => Promise<TileImportProgress>;
};

/** Rematch batches after a city's last cell — leftover pending runs continue via the city pipeline. */
export const MATCH_BATCHES_AFTER_IMPORT = 4;

type Dependencies = {
  overpass: Pick<OverpassClient, "fetchBoundary" | "fetchStreetsInBox">;
  areas: Pick<
    AreaRepository,
    "hasImportTiles" | "startTiledImport" | "importExtent" | "nextImportTile" | "importTile" | "finishTiledImport"
  >;
  coverage: Pick<CoverageRepository, "markActivitiesPendingInBox" | "matchPendingActivities">;
  now?: () => number;
};

/**
 * A whole city in one Overpass answer and one PostGIS statement stops fitting in a serverless invocation
 * once the city is large. Cell by cell, every step is small whatever the city's size, a cut-off loses one
 * cell at most, and the cells the runners ran through go first: their streets are matched while the rest
 * of the city is still on its way.
 *
 * A cell is asked only for the part of it the city reaches into: a commune is a small corner of its cells, and the
 * rest of each answer was thrown away. A city no larger than one cell is asked for once, for all its cells
 * (ADR 0081).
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
      const sharesOneAnswer = extent != null && fitsOneCell(extent);
      /** Answers asked for and not yet stored, by cell; a small city's cells share one, under one key. */
      const answers = new Map<string, Promise<{ streets: AreaStreet[]; fetchMs: number }>>();
      const ask = (tile: ImportTile) => {
        const key = sharesOneAnswer ? "city" : `${tile.x}:${tile.y}`;
        let answer = answers.get(key);
        if (!answer) {
          const asked = now();
          const box = sharesOneAnswer ? extent : extent ? boxWithin(tile.box, extent) : tile.box;
          answer = overpass.fetchStreetsInBox(box).then((streets) => ({ streets, fetchMs: Math.round(now() - asked) }));
          // Awaited when its cell comes up, where a failure is thrown: until then it must not go unhandled.
          answer.catch(() => {});
          answers.set(key, answer);
        }
        return { key, answer };
      };

      let tilesImported = 0;
      for (;;) {
        const tile = await areas.nextImportTile(osmRelationId);
        if (!tile) break;

        const { key, answer } = ask(tile);
        // The cell after this one is asked for while this one is fetched and stored.
        const following = await areas.nextImportTile(osmRelationId, 1);
        if (following) ask(following);
        const { streets, fetchMs } = await answer;
        if (!sharesOneAnswer) answers.delete(key);
        await areas.importTile(osmRelationId, tile, streets, fetchMs);
        tilesImported += 1;
        // Runs matched before this cell arrived found no street here. Only those through the city's part of the
        // cell: the rest of the cell is other towns, whose runs gain nothing from this one (ADR 0082).
        const cityPart = extent ? boxWithin(tile.box, extent) : tile.box;
        const marked = await coverage.markActivitiesPendingInBox(osmRelationId, cityPart);
        // A small city's cells land together: its runs are matched once, after the last one. A large city's
        // cells take their time: the runner sees each one's streets as it lands.
        const stop = shouldStop();
        if (marked > 0 && (!sharesOneAnswer || (stop && matchRuns))) await coverage.matchPendingActivities();

        // No pause before the next cell: public Overpass instances limit query slots, not rate (ADR 0033). One
        // import holds two at most: this cell's answer and the next one's (ADR 0081).
        if (stop) return { done: false, tilesImported };
      }

      await areas.finishTiledImport(osmRelationId);
      if (matchRuns) await matchInLanes(() => coverage.matchPendingActivities(), MATCH_BATCHES_AFTER_IMPORT);
      return { done: true, tilesImported };
    },
  };
}

import { matchInLanes } from "@/server/coverage/match-lanes";
import type { AreaRepository } from "@/server/repositories/area-repository";
import type { CityImportQueueRepository } from "@/server/repositories/city-import-queue-repository";
import type { OverpassClient } from "@/server/osm/overpass-client";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";

import { createCityTileImportService, MATCH_BATCHES_AFTER_IMPORT } from "./city-tile-import-service";

export type CityImportQueueResult = {
  /** The city is complete (false while a large city is still partly imported). */
  imported: boolean;
  cityName: string | null;
  hasMore: boolean;
};

export type CityImportQueueService = {
  /**
   * Advances the next queued city's street import (or skips it if another job already finished it).
   * A city too large for the time budget goes back in the queue and resumes on the next call.
   */
  processNext: () => Promise<CityImportQueueResult>;
  /**
   * Imports queued cities one after another until the queue is empty, every import slot is taken, or `shouldStop`
   * says the invocation is out of time. One invocation for many cities: a hop per city was cut short by the platform's loop detection.
   * `claimed` counts the cities it took from the queue: none when every waiting one is held back (bulk daily cap).
   */
  drain: (shouldStop: () => boolean) => Promise<CityImportQueueResult & { claimed: number }>;
  hasWork: () => Promise<boolean>;
  hasWorkForUser: (userId: string) => Promise<boolean>;
  hasImportRunning: () => Promise<boolean>;
  hasImportSlot: () => Promise<boolean>;
  reviveStalled: (userId?: string) => Promise<boolean>;
  listRunnersHeldBack: CityImportQueueRepository["listRunnersHeldBack"];
};

/** Leaves room, inside the pipeline route's 300 s, for a last cell Overpass retries and the final twin pairing. */
export const IMPORT_BUDGET_MS = 100_000;

type Dependencies = {
  areas: AreaRepository;
  importQueue: CityImportQueueRepository;
  overpass: OverpassClient;
  coverage: Pick<CoverageRepository, "markActivitiesPendingInBox" | "matchPendingActivities">;
  budgetMs?: number;
  /** Whether the invocation may make few more outgoing calls: the city goes back in the queue. */
  isLowOnCalls?: () => boolean;
  /** Told of every city whose import completed: its public pages, frozen if it was archived, are dropped (ADR 0089). */
  onCityImported?: (osmRelationId: number) => Promise<void>;
  now?: () => number;
};

export function createCityImportQueueService({
  areas,
  importQueue,
  overpass,
  coverage,
  budgetMs = IMPORT_BUDGET_MS,
  isLowOnCalls = () => false,
  onCityImported = async () => {},
  now = Date.now,
}: Dependencies): CityImportQueueService {
  const tileImport = createCityTileImportService({ areas, overpass, coverage, now });

  async function matchRuns(batches: number) {
    await matchInLanes(
      () =>
        coverage.matchPendingActivities().catch((error: unknown) => {
          console.error(error);
          return 0;
        }),
      batches,
    );
  }

  /** One queued city. `matchAfterCity` false leaves its runs pending for the caller to match. */
  async function importNext(matchAfterCity: boolean): Promise<CityImportQueueResult> {
    const job = await importQueue.claimNext();
    if (!job) return { imported: false, cityName: null, hasMore: false };

    try {
      // Another athlete (or a previous job) may already have filled the shared street cache.
      if (await areas.hasStreetsImported(job.osmRelationId)) {
        await importQueue.complete(job.osmRelationId);
        await coverage.matchPendingActivities().catch((error: unknown) => console.error(error));
        return { imported: false, cityName: job.name, hasMore: await importQueue.hasWork() };
      }

      const deadline = now() + budgetMs;
      const progress = await tileImport.advance(
        job.osmRelationId,
        () => now() >= deadline || isLowOnCalls(),
        matchAfterCity,
      );
      if (!progress.done) {
        await importQueue.release(job.osmRelationId);
        return { imported: false, cityName: job.name, hasMore: true };
      }
      await importQueue.complete(job.osmRelationId);
      await onCityImported(job.osmRelationId).catch((error: unknown) => console.error(error));
      return { imported: true, cityName: job.name, hasMore: await importQueue.hasWork() };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Failed to import city ${job.osmRelationId} (${job.name}):`, error);
      await importQueue.fail(job.osmRelationId, message);
      return { imported: false, cityName: job.name, hasMore: await importQueue.hasWork() };
    }
  }

  const service: CityImportQueueService = {
    async drain(shouldStop) {
      for (let claimed = 0; ;) {
        const result = await importNext(false);
        if (result.cityName !== null) claimed += 1;
        if (!result.hasMore || shouldStop() || isLowOnCalls()) {
          // Once for all the cities of this drain: a run through three neighbouring towns is matched one time,
          // not three. As many batches as each city would have had; the rest continue via the city pipeline.
          await matchRuns(claimed * MATCH_BATCHES_AFTER_IMPORT);
          return { ...result, claimed };
        }
      }
    },
    async hasWork() {
      return importQueue.hasWork();
    },
    async processNext() {
      return importNext(true);
    },
    async hasWorkForUser(userId) {
      return importQueue.hasWorkForUser(userId);
    },
    async hasImportRunning() {
      return importQueue.hasImportRunning();
    },
    async hasImportSlot() {
      return importQueue.hasImportSlot();
    },
    async reviveStalled(userId) {
      return importQueue.reviveStalled(userId);
    },
    listRunnersHeldBack: importQueue.listRunnersHeldBack,
  };
  return service;
}

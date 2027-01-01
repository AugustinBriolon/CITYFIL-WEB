import type { StravaAccount } from "@/server/db/schema";
import type { OverpassClient } from "@/server/osm/overpass-client";
import type { PipelineHop } from "@/server/pipeline/pipeline-hop";
import type { CityPlaceRepository } from "@/server/repositories/city-place-repository";
import { STREET_OFFSET_BATCH_SIZE, type CoverageRepository } from "@/server/repositories/coverage-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";

import type { CityImportQueueService } from "./city-import-queue-service";
import type { ConquestService } from "./conquest-service";
import type { FullTraceService } from "./full-trace-service";
import { REVIEWS_PER_TICK, type StravaReviewService } from "./strava-review-service";
import type { ZoneService } from "./zone-service";

/** Runners picked up per tick; the next tick, 30 minutes later (ADR 0057), takes the following ones. */
export const MAX_RUNNERS_PER_TICK = 10;
/**
 * Full traces read per tick (ADRs 0052, 0057): a tick every 30 minutes makes 30 in one burst and at most 1,440 a
 * day, under Strava's read limits of 200 a quarter hour and 2,000 a day with room for sign-ins, syncs and webhooks.
 */
export const FULL_TRACES_PER_TICK = 30;
/**
 * Cities whose parks and watersides are read per tick (ADR 0062), when time is left after the street queue: one
 * Overpass request each, so 144 a day at most, far more than the cities imported in a day. A city Overpass refuses
 * stays pending for the next tick.
 */
export const PLACE_CITIES_PER_TICK = 3;

/**
 * Cities cut into neighbourhoods per tick (ADR 0094), before anyone opens them. A second each at most but for the very
 * largest; a new city is cut as its import ends, so this only catches up.
 */
export const CITIES_CUT_PER_TICK = 100;

type ImportQueue = Pick<CityImportQueueService, "drain" | "hasWork" | "hasImportSlot" | "reviveStalled">;

type Dependencies = {
  users: Pick<UserRepository, "listAnalysisPendingIds">;
  accounts: Pick<StravaAccountRepository, "findByUserId">;
  cityImportQueue: ImportQueue;
  runHop: (hop: PipelineHop) => Promise<void>;
  fullTraces: Pick<FullTraceService, "fetchMissing">;
  coverage: Pick<CoverageRepository, "matchPendingActivities" | "measurePendingStreetOffsets">;
  conquest: Pick<ConquestService, "refreshForUser">;
  cityPlaces: Pick<CityPlaceRepository, "listPending" | "replace">;
  overpass: Pick<OverpassClient, "fetchPlaces">;
  zones: Pick<ZoneService, "cutCitiesAhead">;
  stravaReview: Pick<StravaReviewService, "reviewDue">;
};

/**
 * The first import stopped mid-way, or before its first page was read: nothing but this restarts it. A runner who
 * unticked activity access has to consent again first, which starts a sync by itself.
 */
function isHistoryUnfinished(account: StravaAccount) {
  if (account.activityAccessDeniedAt) return false;
  return account.historySyncPage !== null || account.lastSyncedAt === null;
}

/**
 * Restarts background work whose chain of hops died (a timeout, a refused hop) while the app is closed:
 * every runner still waiting for their analysis gets a hop, a few runs imported from Strava's list get their full
 * trace, imports whose hop died are put back in line, then the street queue is drained if a slot is free, and
 * runners' cities are cut into neighbourhoods, a few runners' Strava runs are read again, and cities without places
 * get theirs with the time left.
 *
 * Returns whether work is left for another tick soon. When none is, the job queue lets the database sleep for hours
 * instead of waking it every 30 minutes for nothing (ADR 0077).
 */
export async function runPipelineWatchdog(
  {
    users,
    accounts,
    cityImportQueue,
    runHop,
    fullTraces,
    coverage,
    conquest,
    cityPlaces,
    overpass,
    zones,
    stravaReview,
  }: Dependencies,
  shouldStop: () => boolean,
): Promise<boolean> {
  let more = false;
  const pending = await users.listAnalysisPendingIds(MAX_RUNNERS_PER_TICK);
  more ||= pending.length > 0;
  for (const userId of pending) {
    const account = await accounts.findByUserId(userId);
    await runHop({ kind: account && isHistoryUnfinished(account) ? "history" : "cities", userId, hop: 0 });
  }
  // Best effort, like every coverage step: a Strava outage must not stop the street queue below.
  await fullTraces
    .fetchMissing(FULL_TRACES_PER_TICK)
    .then(async ({ fetched, runners }) => {
      more ||= fetched >= FULL_TRACES_PER_TICK;
      if (runners.length === 0) return;
      await coverage.matchPendingActivities();
      // A full trace adds streets: the runner's distance, communes and badges follow, silently (no push).
      for (const userId of runners) await conquest.refreshForUser(userId);
    })
    .catch((error: unknown) => {
      more = true;
      console.error("Full traces failed", error);
    });
  // Runs matched outside a cities hop (bulk imports, webhooks, full traces): their street offset (ADR 0084).
  await coverage
    .measurePendingStreetOffsets()
    .then((measured) => {
      more ||= measured >= STREET_OFFSET_BATCH_SIZE;
    })
    .catch((error: unknown) => console.error("Street offsets failed", error));
  await cityImportQueue.reviveStalled();
  if (!shouldStop() && (await cityImportQueue.hasWork()) && (await cityImportQueue.hasImportSlot())) {
    await cityImportQueue.drain(shouldStop);
  }
  await zones
    .cutCitiesAhead(CITIES_CUT_PER_TICK, shouldStop)
    .then((cut) => {
      more ||= cut >= CITIES_CUT_PER_TICK;
    })
    .catch((error: unknown) => console.error("Cities not cut", error));
  // Here because the database is awake already (ADR 0114): a review has no schedule of its own.
  await stravaReview
    .reviewDue(REVIEWS_PER_TICK, shouldStop)
    .then((reviewed) => {
      more ||= reviewed >= REVIEWS_PER_TICK;
    })
    .catch((error: unknown) => console.error("Strava reviews failed", error));
  // shortcut: retries the largest pending cities first, so three that always fail would block the rest; none has.
  const placeCities = await cityPlaces.listPending(PLACE_CITIES_PER_TICK);
  more ||= placeCities.length >= PLACE_CITIES_PER_TICK;
  for (const city of placeCities) {
    if (shouldStop()) return true;
    await overpass
      .fetchPlaces(city.areaId)
      .then((shapes) => cityPlaces.replace(city.areaId, shapes))
      .catch((error: unknown) => console.error(`Places of ${city.name} failed`, error));
  }
  return more || shouldStop() || (await cityImportQueue.hasWork());
}

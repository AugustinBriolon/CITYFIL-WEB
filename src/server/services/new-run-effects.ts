import type { CoverageRepository } from "@/server/repositories/coverage-repository";

import type { ConquestService } from "./conquest-service";
import type { RunNotifyService } from "./run-notify-service";
import type { ZoneService } from "./zone-service";

export type NewRunEffectsDependencies = {
  coverage: Pick<CoverageRepository, "matchPendingActivities" | "listCityCoverage">;
  /** Absent: runs are stored without telling the runner what they conquered. */
  runNotify?: Pick<RunNotifyService, "announceRun" | "announceBadges" | "announceZones">;
  /** Absent: badges wait for the next pipeline run. */
  conquest?: Pick<ConquestService, "refreshForUser">;
  /** Absent: neighbourhoods wait for the next pipeline run. */
  zones?: Pick<ZoneService, "refreshForUser">;
};

/**
 * Stores one new run, then matches it against streets and tells the runner what it conquered, whatever its source
 * (a Strava webhook or a run recorded in the app). Only `store` may throw: matching, notifications and badges are
 * best effort, so a failure there never loses the run.
 */
export async function storeAndAnnounceRun(
  { coverage, runNotify, conquest, zones }: NewRunEffectsDependencies,
  userId: string,
  store: () => Promise<void>,
): Promise<void> {
  // What the runner owned before this run: the difference after matching is what it conquered. A run stored
  // twice finds nothing new the second time, so it never notifies twice.
  const before = runNotify ? await coverage.listCityCoverage(userId) : [];
  await store();
  const matched = await coverage
    .matchPendingActivities({ userId })
    .then(() => true)
    .catch((error: unknown) => {
      console.error(error);
      return false;
    });
  if (!matched) return;
  if (runNotify) {
    await coverage
      .listCityCoverage(userId)
      .then((after) => runNotify.announceRun(userId, before, after))
      .catch((error: unknown) => console.error("Run notification failed", error));
  }
  if (conquest) {
    await conquest
      .refreshForUser(userId)
      .then(({ newBadges }) => (newBadges.length ? runNotify?.announceBadges(userId, newBadges) : null))
      .catch((error: unknown) => console.error("Badge refresh failed", error));
  }
  // After the stats: the streak is written on the row they create.
  if (zones) {
    await zones
      .refreshForUser(userId)
      .then(({ newZones }) => runNotify?.announceZones(userId, newZones))
      .catch((error: unknown) => console.error("Neighbourhood refresh failed", error));
  }
}

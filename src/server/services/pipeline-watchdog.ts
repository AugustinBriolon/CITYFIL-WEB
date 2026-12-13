import type { PipelineHop } from "@/server/pipeline/pipeline-hop";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { StravaAccountRepository } from "@/server/repositories/strava-account-repository";
import type { UserRepository } from "@/server/repositories/user-repository";

import type { CityImportQueueService } from "./city-import-queue-service";
import type { ConquestService } from "./conquest-service";
import type { FullTraceService } from "./full-trace-service";

/** Runners picked up per tick; the next tick, 30 minutes later (ADR 0057), takes the following ones. */
export const MAX_RUNNERS_PER_TICK = 10;
/**
 * Full traces read per tick (ADRs 0052, 0057): a tick every 30 minutes makes 30 in one burst and at most 1,440 a
 * day, under Strava's read limits of 200 a quarter hour and 2,000 a day with room for sign-ins, syncs and webhooks.
 */
export const FULL_TRACES_PER_TICK = 30;

type ImportQueue = Pick<CityImportQueueService, "drain" | "hasWork" | "hasImportSlot" | "reviveStalled">;

type Dependencies = {
  users: Pick<UserRepository, "listAnalysisPendingIds">;
  accounts: Pick<StravaAccountRepository, "findByUserId">;
  cityImportQueue: ImportQueue;
  runHop: (hop: PipelineHop) => Promise<void>;
  fullTraces: Pick<FullTraceService, "fetchMissing">;
  coverage: Pick<CoverageRepository, "matchPendingActivities">;
  conquest: Pick<ConquestService, "refreshForUser">;
};

/**
 * Restarts background work whose chain of hops died (a timeout, a refused hop) while the app is closed:
 * every runner still waiting for their analysis gets a hop, a few runs imported from Strava's list get their full
 * trace, imports whose hop died are put back in line, then the street queue is drained if a slot is free.
 */
export async function runPipelineWatchdog(
  { users, accounts, cityImportQueue, runHop, fullTraces, coverage, conquest }: Dependencies,
  shouldStop: () => boolean,
): Promise<void> {
  for (const userId of await users.listAnalysisPendingIds(MAX_RUNNERS_PER_TICK)) {
    const account = await accounts.findByUserId(userId);
    await runHop({ kind: account?.historySyncPage ? "history" : "cities", userId, hop: 0 });
  }
  // Best effort, like every coverage step: a Strava outage must not stop the street queue below.
  await fullTraces
    .fetchMissing(FULL_TRACES_PER_TICK)
    .then(async ({ runners }) => {
      if (runners.length === 0) return;
      await coverage.matchPendingActivities();
      // A full trace adds streets: the runner's distance, communes and badges follow, silently (no push).
      for (const userId of runners) await conquest.refreshForUser(userId);
    })
    .catch((error: unknown) => console.error("Full traces failed", error));
  await cityImportQueue.reviveStalled();
  if ((await cityImportQueue.hasWork()) && (await cityImportQueue.hasImportSlot())) {
    await cityImportQueue.drain(shouldStop);
  }
}

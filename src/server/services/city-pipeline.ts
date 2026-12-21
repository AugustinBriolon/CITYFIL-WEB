import "server-only";

import { after } from "next/server";

import { matchInLanes } from "@/server/coverage/match-lanes";
import { getServerEnv } from "@/server/env";
import { findJobQueue } from "@/server/jobs/job-queue";
import {
  MAX_PIPELINE_HOPS,
  PIPELINE_HOP_PATH,
  type PipelineHop,
  planAfterCitiesHop,
  sealPipelineHop,
} from "@/server/pipeline/pipeline-hop";
import { runLeasedHop } from "@/server/pipeline/pipeline-lease";
import { logPipelineEvent } from "@/server/pipeline/pipeline-log";
import { getServices } from "@/server/services";

/** Batches of runs one cities hop matches: a first history is matched in a hop or two, not one hop per batch. */
export const MATCH_BATCHES_PER_HOP = 24;

/** How long one watchdog tick starts new work for. */
export const DRAIN_BUDGET_MS = 170_000;

/** Continues a first-history Strava import (one page per hop), then discovers cities and imports their streets. */
export function scheduleHistoryThenCities(userId: string) {
  dispatchHop({ kind: "history", userId, hop: 0 });
}

/**
 * Discovers cities for a user, rematches runs, imports missing streets a few cities at a time, and notifies
 * when discovery, matching and this runner's queued cities are done.
 */
export function scheduleCityPipeline(userId: string) {
  dispatchHop({ kind: "cities", userId, hop: 0 });
}

/**
 * Queues the hop once the current response is out; the queue delivers it to a fresh invocation, and again if that one
 * throws or is cut off (ADR 0073). Without a queue (local development, CI) it runs in-process.
 */
function dispatchHop(hop: PipelineHop) {
  if (hop.hop > MAX_PIPELINE_HOPS) {
    logPipelineEvent({ event: "pipeline_cap_reached", kind: hop.kind, hop: hop.hop, userId: hop.userId });
    return;
  }
  const jobs = findJobQueue();
  after(async () => {
    if (!jobs) return runPipelineHop(hop);
    try {
      const message = sealPipelineHop(getServerEnv().AUTH_SECRET, hop, Date.now());
      // One line per runner and kind of hop: an import must not hold back the matching of what is already there.
      await jobs.add(`${hop.kind}:${hop.userId}`, [{ path: PIPELINE_HOP_PATH, body: JSON.stringify(message) }]);
    } catch (error) {
      // Better a hop that may run short of time than a chain that silently stops.
      console.error("Pipeline hop could not be queued; running it in-process", error);
      await runPipelineHop(hop);
    }
  });
}

/**
 * For the watchdog, which restarts several runners in one invocation: each in its own job where there is a job queue,
 * since together their lookups go past the calls one job may make; in-process elsewhere.
 */
export async function restartPipelineHop(hop: PipelineHop) {
  if (findJobQueue()) dispatchHop(hop);
  else await runPipelineHop(hop);
}

/** Runs one hop and never throws: for in-process runs, which have no retry. */
export async function runPipelineHop(hop: PipelineHop) {
  try {
    await executePipelineHop(hop);
  } catch (error) {
    console.error(`Pipeline hop "${hop.kind}" failed`, error);
  }
}

/** Runs one hop. Throws when its step fails, so the queue delivers it again (ADR 0073). */
export async function executePipelineHop(hop: PipelineHop) {
  const services = getServices();
  const dispatch = (kind: PipelineHop["kind"]) => dispatchHop({ kind, userId: hop.userId, hop: hop.hop + 1 });
  const startedAt = Date.now();
  const log = (outcome: "ran" | "skipped" | "failed") =>
    logPipelineEvent({
      event: "pipeline_hop",
      kind: hop.kind,
      hop: hop.hop,
      userId: hop.userId,
      outcome,
      ms: Date.now() - startedAt,
    });
  try {
    log(await runLeasedHop(services.pipelineLeases, hop, dispatch, (next) => runStep(hop, next)));
  } catch (error) {
    log("failed");
    throw error;
  }
}

async function runStep(hop: PipelineHop, next: (kind: PipelineHop["kind"]) => void) {
  const services = getServices();
  switch (hop.kind) {
    case "history": {
      const result = await services.runSync.syncRuns(hop.userId);
      next(result.continues ? "history" : "cities");
      return;
    }
    case "import": {
      // One invocation drains the queue: a hop per city tripped the platform's loop detection (HTTP 508).
      const deadline = Date.now() + DRAIN_BUDGET_MS;
      const { claimed } = await services.cityImportQueue.drain(() => Date.now() >= deadline);
      // Nothing claimable (a runner's city held back by the bulk daily cap): back to cities would queue this
      // import again, hop after hop up to the cap. The watchdog cron picks the runner up later.
      if (claimed > 0) next("cities");
      else logPipelineEvent({ event: "pipeline_import_idle", userId: hop.userId });
      return;
    }
    case "cities": {
      const { cityDetection, cityImportQueue, analysisNotify, accounts, coverage } = services;
      // Each step on its own: one that throws must not leave a queued street import with nobody driving it.
      const attempt = <T>(step: string, run: () => Promise<T>) =>
        run().catch((error: unknown) => {
          console.error(`Cities hop: ${step} failed`, error);
          return null;
        });
      const discovery = await attempt("discovery", () => cityDetection.discoverCitiesForUser(hop.userId));
      // Against the streets already in the shared tables, whatever discovery found.
      const matched = await attempt("matching", () =>
        matchInLanes(() => coverage.matchPendingActivities({ userId: hop.userId }), MATCH_BATCHES_PER_HOP),
      );
      const conquest = await attempt("conquest", () => services.conquest.refreshForUser(hop.userId));
      if (conquest?.newBadges.length)
        await attempt("badges", () => services.runNotify.announceBadges(hop.userId, conquest.newBadges));
      const zones = await attempt("zones", () => services.zones.refreshForUser(hop.userId));
      if (zones?.newZones.length)
        await attempt("zone push", () => services.runNotify.announceZones(hop.userId, zones.newZones));
      const [stillMatching, importWaiting, importRunning, importSlotFree] = await Promise.all([
        coverage.hasPendingMatch({ userId: hop.userId }),
        cityImportQueue.hasWorkForUser(hop.userId),
        cityImportQueue.hasImportRunning(),
        cityImportQueue.hasImportSlot(),
      ]);
      const plan = planAfterCitiesHop({
        discoveryContinues: discovery?.continues ?? false,
        stillMatching,
        matchingProgressed: (matched ?? 0) > 0,
        importWaiting,
        importRunning,
        importSlotFree,
      });
      if (plan.continueCities) next("cities");
      if (plan.startImport) next("import");
      if (plan.notify) {
        const account = await accounts.findByUserId(hop.userId);
        // Without Strava the runs came from Apple Health, all of them stored before the wait began.
        if (!account || account.lastSyncedAt) await analysisNotify.notifyIfPending(hop.userId);
      }
      // Once the runner has their map: a signal only the admin reads (ADR 0084). What is left, the watchdog measures.
      await attempt("street offsets", () =>
        matchInLanes(() => coverage.measurePendingStreetOffsets({ userId: hop.userId }), MATCH_BATCHES_PER_HOP),
      );
      return;
    }
  }
}

import "server-only";

import type { RunSyncActionResult } from "@/lib/runs/run-sync-result";
import { runPipelineNow } from "@/server/jobs/job-queue";
import { toSyncFailure } from "@/server/runs/to-sync-failure";
import { scheduleCityPipeline, scheduleHistoryThenCities } from "@/server/services/city-pipeline";
import { getServices } from "@/server/services";

/** Pulls new Strava runs for one user and schedules the city pipeline; shared by the runner's and the admin's sync. */
export async function syncRunsNow(userId: string): Promise<RunSyncActionResult> {
  try {
    const result = await getServices().runSync.syncRuns(userId);
    if (result.continues) scheduleHistoryThenCities(userId);
    scheduleCityPipeline(userId);
    if (result.syncedRuns > 0) runPipelineNow();
    return { status: "success", syncedRuns: result.syncedRuns };
  } catch (error) {
    console.error("Run sync failed", error);
    // A first import that failed waits for the pipeline's tick, which may be resting for hours (ADR 0077).
    runPipelineNow();
    return { status: "error", ...toSyncFailure(error) };
  }
}

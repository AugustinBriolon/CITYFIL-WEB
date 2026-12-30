import { NextResponse } from "next/server";

import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { manualSyncLimitMessage } from "@/server/runs/manual-sync-rate-limit";
import { toSyncFailure } from "@/server/runs/to-sync-failure";
import { runPipelineNow } from "@/server/jobs/job-queue";
import { scheduleCityPipeline, scheduleHistoryThenCities } from "@/server/services/city-pipeline";
import { getServices } from "@/server/services";

/** Manual Strava sync for the mobile client (same rate limit as the web globe). */
export async function POST(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  // No Strava account (the App Review demo account): nothing to import, which is not a failure.
  if (!(await getServices().accounts.findByUserId(userOrError.id))) {
    return NextResponse.json({ status: "success", syncedRuns: 0, continues: false });
  }

  const slot = await getServices().consumeUsage(userOrError.id, "manualSync");
  if (!slot.ok) {
    return NextResponse.json(
      { status: "error", reason: "rate-limited", message: manualSyncLimitMessage(slot.retryAfterSeconds) },
      { status: 429, headers: { "Retry-After": String(slot.retryAfterSeconds) } },
    );
  }

  try {
    const result = await getServices().runSync.syncRuns(userOrError.id);
    if (result.continues) scheduleHistoryThenCities(userOrError.id);
    scheduleCityPipeline(userOrError.id);
    if (result.syncedRuns > 0) runPipelineNow();
    return NextResponse.json({ status: "success", syncedRuns: result.syncedRuns, continues: result.continues });
  } catch (error) {
    console.error("Mobile run sync failed", error);
    // A first import that failed waits for the pipeline's tick, which may be resting for hours (ADR 0077).
    runPipelineNow();
    return NextResponse.json({ status: "error", ...toSyncFailure(error) }, { status: 502 });
  }
}

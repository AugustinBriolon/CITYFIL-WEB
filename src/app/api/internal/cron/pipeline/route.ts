import { after } from "next/server";

import { isCronCall } from "@/server/cron/is-cron-call";
import { isLowOnCalls, withCallBudget } from "@/server/jobs/call-budget";
import { getServices } from "@/server/services";
import { DRAIN_BUDGET_MS, restartPipelineHop } from "@/server/services/city-pipeline";
import { runPipelineWatchdog } from "@/server/services/pipeline-watchdog";

export const maxDuration = 300;

/** Every 30 minutes (see `cloudflare/wrangler.jobs.jsonc`, ADR 0057): restarts background work nobody is driving any more. */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const deadline = Date.now() + DRAIN_BUDGET_MS;
  after(() =>
    withCallBudget(async () => {
      const { users, accounts, cityImportQueue, fullTraces, coverage, conquest, cityPlaces, overpass, queryStats } =
        getServices();
      // What the database ran since it woke is lost when it sleeps (ADR 0065). Before the work, in case the tick is cut
      // short; after it, because a tick that woke the database has nothing to keep yet but its own queries.
      const keepQueryStats = () =>
        queryStats.snapshot().catch((error: unknown) => console.error("Query stats snapshot failed", error));
      await keepQueryStats();
      await runPipelineWatchdog(
        {
          users,
          accounts,
          cityImportQueue,
          runHop: restartPipelineHop,
          fullTraces,
          coverage,
          conquest,
          cityPlaces,
          overpass,
        },
        () => Date.now() >= deadline || isLowOnCalls(),
      ).catch((error: unknown) => console.error("Pipeline watchdog failed", error));
      await keepQueryStats();
    }),
  );
  return new Response(null, { status: 202 });
}

import { loadCityPlaces } from "@/server/cities/public-city-pages";
import { isCronCall } from "@/server/cron/is-cron-call";
import { isLowOnCalls, withCallBudget } from "@/server/jobs/call-budget";
import { getServices } from "@/server/services";
import { DRAIN_BUDGET_MS, restartPipelineHop } from "@/server/services/city-pipeline";
import { runPipelineWatchdog } from "@/server/services/pipeline-watchdog";

/**
 * Asked by the job queue (`cloudflare/jobs.mjs`, ADR 0073): restarts background work nobody is driving any more, and
 * says in `x-more-work` whether some is left. The queue waits for the answer, so the work runs before it, not after.
 * With none left it skips the next ticks for hours and the database sleeps (ADR 0077).
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const deadline = Date.now() + DRAIN_BUDGET_MS;
  const more = await withCallBudget(async () => {
    const {
      users,
      accounts,
      cityImportQueue,
      coverage,
      cityPlaces,
      overpass,
      ownerAlerts,
      queryStats,
      zones,
      stravaReview,
    } = getServices();
    // What the database ran since it woke is lost when it sleeps (ADR 0065). Before the work, in case the tick is cut
    // short; after it, because a tick that woke the database has nothing to keep yet but its own queries.
    const keepQueryStats = () =>
      queryStats.snapshot().catch((error: unknown) => console.error("Query stats snapshot failed", error));
    await keepQueryStats();
    const left = await runPipelineWatchdog(
      {
        users,
        accounts,
        cityImportQueue,
        runHop: restartPipelineHop,
        coverage,
        cityPlaces: {
          listPending: cityPlaces.listPending,
          replace: async (areaId, shapes) => {
            await cityPlaces.replace(areaId, shapes);
            await loadCityPlaces.forget(areaId);
          },
        },
        overpass,
        zones,
        stravaReview,
      },
      () => Date.now() >= deadline || isLowOnCalls(),
    ).catch((error: unknown) => {
      console.error("Pipeline watchdog failed", error);
      return true;
    });
    // On this tick because the database is awake for it. After the work: an import it just restarted may have ended.
    await ownerAlerts.checkAndAlert().catch((error: unknown) => console.error("Owner alerts failed", error));
    await keepQueryStats();
    return left;
  });
  return new Response(null, { status: 200, headers: { "x-more-work": more ? "1" : "0" } });
}

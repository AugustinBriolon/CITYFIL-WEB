import { freezeCityPages } from "@/server/cities/public-city-pages";
import { isCronCall } from "@/server/cron/is-cron-call";
import { findJobQueue } from "@/server/jobs/job-queue";
import { getServices } from "@/server/services";

const PATH = "/api/internal/cron/archive-city-streets";
/** Cities queued by one call, at most. */
const MAX_CITIES = 500;

/**
 * Takes the streets of cities nobody runs in out of the database (ADR 0089), run by hand with the cron secret:
 * `?limit=N` queues the N smallest archivable cities, one job each; `?city=<id>` archives one. Its pages are frozen in
 * the bucket first, then its streets dropped: a city whose pages could not be kept keeps its streets.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });
  const url = new URL(request.url);
  const city = Number(url.searchParams.get("city"));
  if (Number.isSafeInteger(city) && city > 0) return archive(city);

  const limit = Math.min(MAX_CITIES, Math.max(0, Number(url.searchParams.get("limit")) || 0));
  const jobs = findJobQueue();
  if (!jobs) return Response.json({ error: "no job queue here" }, { status: 503 });
  const cities = await getServices().areas.listArchivableCities(limit);
  await jobs.add(
    "archive-city-streets",
    cities.map(({ osmRelationId }) => ({ path: `${PATH}?city=${osmRelationId}` })),
  );
  return Response.json({ queued: cities.length });
}

async function archive(osmRelationId: number) {
  const { areas, publicCities } = getServices();
  // A job delivered twice must not freeze the pages of a city already archived: they would show no street.
  if (!(await areas.hasStreetsImported(osmRelationId))) {
    return Response.json({ city: osmRelationId, archived: false, why: "its streets are not stored" });
  }
  const slug = await publicCities.slugOf(osmRelationId);
  if (slug && !(await freezeCityPages(slug, osmRelationId))) {
    return Response.json({ city: osmRelationId, archived: false, why: "no bucket to keep its pages" }, { status: 503 });
  }
  const archived = await areas.archiveCityStreets(osmRelationId);
  console.info(`City ${osmRelationId} (${slug ?? "no page"}): ${archived ? "archived" : "kept, a runner is there"}`);
  return Response.json({ city: osmRelationId, slug, archived });
}

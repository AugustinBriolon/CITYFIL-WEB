import { placesToShow } from "@/lib/cities/city-places";
import { loadCityPlaces } from "@/server/cities/public-city-pages";
import { isCronCall } from "@/server/cron/is-cron-call";
import { withCallBudget } from "@/server/jobs/call-budget";
import { findJobQueue } from "@/server/jobs/job-queue";
import { getServices } from "@/server/services";

const PATH = "/api/internal/cron/measure-archived-places";
/** Cities queued by one call, at most: each asks a shared public Overpass instance one question. */
const MAX_CITIES = 200;

/**
 * Reads the parks and watersides of cities whose streets left the database (ADR 0117), run by hand with the cron
 * secret. `?city=<id>` measures one and answers what its page would name; it writes nothing without `write=1`.
 * `?limit=N&write=1` queues the N largest never read, one after the other. A city that fails stays to be read.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const write = searchParams.get("write") === "1";
  const city = Number(searchParams.get("city"));
  if (Number.isSafeInteger(city) && city > 0) return withCallBudget(() => measure(city, write));

  const limit = Math.min(MAX_CITIES, Math.max(0, Math.trunc(Number(searchParams.get("limit"))) || 0));
  const cities = await getServices().cityPlaces.listArchivedPending(limit);
  if (!write) return Response.json({ write, pending: cities.length, queued: 0 });
  const jobs = findJobQueue();
  if (!jobs) return Response.json({ error: "no job queue here" }, { status: 503 });
  await jobs.add(
    "measure-archived-places",
    cities.map(({ areaId }) => ({ path: `${PATH}?city=${areaId}&write=1` })),
  );
  return Response.json({ write, pending: cities.length, queued: cities.length });
}

async function measure(areaId: number, write: boolean) {
  try {
    const places = await getServices().archivedPlaces.measure(areaId, { write });
    if (!places) return Response.json({ city: areaId, measured: false, why: "not archived" });
    if (write) await loadCityPlaces.forget(areaId);
    return Response.json({ city: areaId, write, measured: true, found: places.length, shown: placesToShow(places) });
  } catch (error) {
    console.error(`Places of archived city ${areaId} failed`, error);
    return Response.json({ city: areaId, measured: false, why: "failed" }, { status: 502 });
  }
}

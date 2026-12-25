import { forEachInLanes } from "@/lib/in-lanes";
import { listCityPages, loadCityFigures, loadCityRankings } from "@/server/cities/public-city-pages";
import { isCronCall } from "@/server/cron/is-cron-call";
import { getServices } from "@/server/services";

/** Cities read by one call, at most: one file of the bucket each. */
const MAX_CITIES = 200;
/** A Worker opens six connections at once. */
const LANES = 6;

/**
 * Gives cities archived before their street count was kept with them (ADR 0089) the one their frozen page holds, so
 * they are listed again. Run by hand with the cron secret: `?after=<id>&limit=N` handles the next N cities and answers
 * the id to go on from, null at the end. Writes nothing without `write=1`. Safe to run again: a count is only ever
 * added where there is none.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const write = searchParams.get("write") === "1";
  const after = Math.max(0, Number(searchParams.get("after")) || 0);
  const limit = Math.min(MAX_CITIES, Math.max(1, Math.trunc(Number(searchParams.get("limit"))) || MAX_CITIES));

  const { areas } = getServices();
  const cities = await areas.listArchivedWithoutStreetCount({ after, limit });
  /** Cities whose frozen page is missing or counts no street: left as they are, to look at one by one. */
  const unknown: number[] = [];
  let counted = 0;
  let stored = 0;
  await forEachInLanes(cities, LANES, async ({ osmRelationId, slug }) => {
    const page = slug ? await loadCityFigures.frozen(slug) : undefined;
    if (page?.city.areaId !== osmRelationId || !(page.city.streetCount > 0)) {
      unknown.push(osmRelationId);
      return;
    }
    counted += 1;
    if (write && (await areas.storeArchivedStreetCount(osmRelationId, page.city.streetCount))) stored += 1;
  });
  // The lists are kept a day: without this the cities would only come back tomorrow.
  if (stored > 0) await Promise.all([listCityPages.forget(), loadCityRankings.forget()]);
  const next = cities.length === limit ? cities.at(-1)!.osmRelationId : null;
  return Response.json({ write, read: cities.length, counted, stored, unknown: unknown.sort((a, b) => a - b), next });
}

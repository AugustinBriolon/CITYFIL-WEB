import { cityPath } from "@/components/city/city-copy";
import { routePath } from "@/components/city/route-copy";
import { ROUTE_KILOMETRES } from "@/lib/cities/city-routes";
import { citiesToWarm } from "@/lib/cities/warm-up";
import { changedSince, submitToIndexNow } from "@/lib/indexnow";
import { SITE_URL } from "@/lib/site-url";
import { listCityPages, loadCityFigures, loadCityRoute } from "@/server/cities/public-city-pages";
import { isCronCall } from "@/server/cron/is-cron-call";
import { findJobQueue } from "@/server/jobs/job-queue";

export const maxDuration = 300;

/** Stop before Vercel's limit, so the summary always gets out. */
const BUDGET_MS = 270_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tells IndexNow which city pages and loops the last day changed; a failure never stops the warming. */
async function announceChangedCities(cities: Awaited<ReturnType<typeof listCityPages>>) {
  // shortcut: production only, since the key file proves cityfil.run and nothing else.
  if (process.env.VERCEL_ENV !== "production" && process.env.APP_ENV !== "production") return;
  const changed = changedSince(
    cities.filter((city) => city.indexable),
    new Date(Date.now() - DAY_MS),
  );
  const urls = changed.flatMap((city) => [
    `${SITE_URL}${cityPath(city.slug)}`,
    ...ROUTE_KILOMETRES.map((km) => `${SITE_URL}${routePath(city.slug, km)}`),
  ]);
  try {
    console.info(`IndexNow: ${urls.length} addresses, status ${await submitToIndexNow(urls)}`);
  } catch (error) {
    console.error("IndexNow submission failed", error);
  }
}

/**
 * Nightly (see `cloudflare/wrangler.jobs.jsonc`): tells IndexNow what changed, then fills the day's cache with the largest cities' figures and loops (ADR 0041), so
 * neither a visitor nor a crawler waits ~20 s for Paris's loop to be planned.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const deadline = Date.now() + BUDGET_MS;
  let warmed = 0;
  let failed = 0;
  const cities = await listCityPages();
  await announceChangedCities(cities);
  const jobs = findJobQueue();
  if (jobs) {
    // One visit per job: planning sixty large cities' loops here would go past a job's computing time (ADR 0073).
    const paths = citiesToWarm(cities).flatMap(({ slug }) => [
      cityPath(slug),
      ...ROUTE_KILOMETRES.map((km) => routePath(slug, km)),
    ]);
    await jobs.add(
      "warm-city-pages",
      paths.map((path) => ({ path, through: "site" as const })),
    );
    return Response.json({ queued: paths.length });
  }
  for (const city of citiesToWarm(cities)) {
    for (const load of [
      () => loadCityFigures(city.slug),
      ...ROUTE_KILOMETRES.map((km) => () => loadCityRoute(city.slug, km)),
    ]) {
      if (Date.now() >= deadline) return Response.json({ warmed, failed, finished: false });
      try {
        await load();
        warmed += 1;
      } catch (error) {
        failed += 1;
        console.error(`Warming ${city.slug} failed`, error);
      }
    }
  }
  return Response.json({ warmed, failed, finished: true });
}

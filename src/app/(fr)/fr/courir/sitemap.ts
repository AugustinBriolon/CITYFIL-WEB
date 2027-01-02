import type { MetadataRoute } from "next";

import { cityPath, departmentPath } from "@/components/city/city-copy";
import { routePath } from "@/components/city/route-copy";
import { isDepartmentIndexable } from "@/lib/cities/city-page-model";
import { parseRouteSegment } from "@/lib/cities/city-routes";
import { SITE_URL } from "@/lib/site-url";
import { CITIES_SITEMAP, CITY_SITEMAP_IDS, DEPARTMENTS_SITEMAP } from "@/lib/sitemaps";
import { listCityPages } from "@/server/cities/public-city-pages";

// Read at request time (the build has no database); the list itself is cached for a day.
export const dynamic = "force-dynamic";

/** Every loop page gained its climb, its time and the loops nearby that day (ADR 0118). */
const LOOP_PAGES_ENRICHED_AT = "2027-01-02T00:00:00.000Z";

export function generateSitemaps() {
  return CITY_SITEMAP_IDS.map((id) => ({ id }));
}

/** One family of the city pages worth a search result; the hub and the rankings are in the main sitemap. */
export default async function citySitemap({ id }: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const family = await id;
  const cities = (await listCityPages()).filter((city) => city.indexable);

  if (family === CITIES_SITEMAP)
    return cities.map((city) => ({
      url: `${SITE_URL}${cityPath(city.slug)}`,
      // Its streets or its parks, whichever changed last: both are on the page. ISO dates sort as text.
      lastModified: [city.updatedAt, city.placesReadAt ?? ""].sort().at(-1),
    }));

  if (family === DEPARTMENTS_SITEMAP) {
    const counts = new Map<string, number>();
    for (const { department } of cities)
      if (department) counts.set(department.slug, (counts.get(department.slug) ?? 0) + 1);
    return [...counts]
      .filter(([, cityCount]) => isDepartmentIndexable(cityCount))
      .map(([slug]) => ({ url: `${SITE_URL}${departmentPath(slug)}` }));
  }

  const distance = parseRouteSegment(family);
  if (!distance) return [];
  // A loop only changes when its city's streets are imported again, which is what `updatedAt` dates (ADR 0056).
  return cities.map((city) => ({
    url: `${SITE_URL}${routePath(city.slug, distance)}`,
    lastModified: city.updatedAt > LOOP_PAGES_ENRICHED_AT ? city.updatedAt : LOOP_PAGES_ENRICHED_AT,
  }));
}

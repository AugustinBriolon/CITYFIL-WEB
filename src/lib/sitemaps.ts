import { ROUTE_KILOMETRES, routeSegment } from "@/lib/cities/city-routes";
import { SITE_URL } from "@/lib/site-url";

/**
 * The city pages' sitemaps, one per family (`/fr/courir/sitemap/<id>.xml`): Search Console reports indexing per
 * sitemap, so each family's share can be read on its own (ADR 0116).
 */
export const CITIES_SITEMAP = "villes";
export const DEPARTMENTS_SITEMAP = "departements";
export const CITY_SITEMAP_IDS = [CITIES_SITEMAP, DEPARTMENTS_SITEMAP, ...ROUTE_KILOMETRES.map(routeSegment)];

/** Every sitemap of the site. */
export const SITEMAPS = [
  `${SITE_URL}/sitemap.xml`,
  ...CITY_SITEMAP_IDS.map((id) => `${SITE_URL}/fr/courir/sitemap/${id}.xml`),
];

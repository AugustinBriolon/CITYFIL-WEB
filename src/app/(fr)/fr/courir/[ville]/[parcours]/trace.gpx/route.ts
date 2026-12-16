import { routeCopy } from "@/components/city/route-copy";
import { parseRouteSegment, routeSegment } from "@/lib/cities/city-routes";
import { loadCityRoute } from "@/server/cities/public-city-pages";
import { buildRouteGpx } from "@/server/strava/gpx";

export const revalidate = 86400;

export async function generateStaticParams() {
  return [];
}

/** The loop as a GPX file to load on a watch, Strava or Komoot. */
export async function GET(_request: Request, { params }: RouteContext<"/fr/courir/[ville]/[parcours]/trace.gpx">) {
  const { ville, parcours } = await params;
  const kilometres = parseRouteSegment(parcours);
  const route = kilometres ? await loadCityRoute(ville, kilometres) : null;
  if (!route) return new Response("Not found", { status: 404 });
  const coordinates = route.loop.coordinates.map(([lng, lat]) => [lng!, lat!] as [number, number]);
  return new Response(buildRouteGpx(routeCopy(route).gpxName, coordinates), {
    headers: {
      "Content-Type": "application/gpx+xml",
      "Content-Disposition": `attachment; filename="cityfil-${route.city.slug}-${routeSegment(route.kilometres)}.gpx"`,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=86400",
      // A file, not a page: keep it out of search results.
      "X-Robots-Tag": "noindex",
    },
  });
}

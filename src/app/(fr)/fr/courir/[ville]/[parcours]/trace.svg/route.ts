import { parseRouteSegment, routeMapPath } from "@/lib/cities/city-routes";
import { loadCityRoute, loadCityStreetMap } from "@/server/cities/public-city-pages";

export const revalidate = 86400;

export async function generateStaticParams() {
  return [];
}

/** The loop in orange over the city's streets in grey, in the street map's frame. */
export async function GET(_request: Request, { params }: RouteContext<"/fr/courir/[ville]/[parcours]/trace.svg">) {
  const { ville, parcours } = await params;
  const kilometres = parseRouteSegment(parcours);
  const route = kilometres ? await loadCityRoute(ville, kilometres) : null;
  const streets = route ? await loadCityStreetMap(route.city.areaId) : null;
  if (!route || !streets) return new Response("Not found", { status: 404 });
  const [, , width = 1, height = 1] = streets.viewBox.split(" ").map(Number);
  const unit = Math.max(width, height) / 300;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${streets.viewBox}" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${streets.path}" stroke="#5c5a66" stroke-width="${unit * 0.6}"/>` +
    `<path d="${routeMapPath(route.loop.coordinates)}" stroke="#ff8a3d" stroke-width="${unit * 1.6}"/>` +
    `</svg>`;
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=86400",
    },
  });
}

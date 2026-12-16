import type { FeatureCollection, MultiLineString } from "geojson";

import type { SavedRouteOutline, SavedRouteSummary } from "./saved-route";

/** Several routes as one map layer. */
export function toRouteLines(routes: SavedRouteSummary[]): FeatureCollection<MultiLineString> {
  return {
    type: "FeatureCollection",
    features: routes.map(({ outline }) => ({ type: "Feature", properties: {}, geometry: outline })),
  };
}

/** The outline as an SVG path, north up and undistorted, centred in a square of `size` with `margin` left around it. */
export function outlinePath(outline: SavedRouteOutline, size: number, margin: number): string {
  const points = outline.coordinates.flat();
  const lats = points.map(([, lat]) => lat);
  const north = Math.max(...lats);
  const south = Math.min(...lats);
  // A degree of longitude shrinks away from the equator.
  const squeeze = Math.cos((((north + south) / 2) * Math.PI) / 180);
  const xs = points.map(([lng]) => lng * squeeze);
  const west = Math.min(...xs);
  const width = Math.max(...xs) - west;
  const height = north - south;
  const scale = (size - 2 * margin) / (Math.max(width, height) || 1);
  const left = (size - width * scale) / 2;
  const top = (size - height * scale) / 2;

  return outline.coordinates
    .map((line) =>
      line
        .map(([lng, lat], index) => {
          const x = left + (lng * squeeze - west) * scale;
          const y = top + (north - lat) * scale;
          return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(""),
    )
    .join("");
}

export type CityRoutes = { areaId: number; cityName: string; routes: SavedRouteSummary[] };

/** Routes under their city, keeping the order they came in: the city of the newest route leads. */
export function groupByCity(routes: SavedRouteSummary[]): CityRoutes[] {
  const cities = new Map<number, CityRoutes>();
  for (const route of routes) {
    const city = cities.get(route.areaId);
    if (city) city.routes.push(route);
    else cities.set(route.areaId, { areaId: route.areaId, cityName: route.cityName, routes: [route] });
  }
  return [...cities.values()];
}

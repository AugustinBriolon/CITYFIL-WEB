import type { LineString, MultiLineString } from "geojson";

import type { LngLatBounds } from "@/lib/runs/run-geojson";

import type { NewSavedRoute, SavedRoutePlan } from "./saved-route";

/** Running pace used to tell how long a route takes, as the phone does: 6 minutes a kilometre. */
const SECONDS_PER_KILOMETER = 360;

export function routeKilometers(pathMeters: number): string {
  return (pathMeters / 1000).toFixed(1);
}

export function routeMinutes(pathMeters: number): number {
  return Math.round(((pathMeters / 1000) * SECONDS_PER_KILOMETER) / 60);
}

/** The name a route gets until the runner types one: where it is and how long. */
export function defaultRouteName(cityName: string, pathMeters: number): string {
  return `${cityName} · ${routeKilometers(pathMeters)} km`;
}

/** A fresh plan in the shape it is saved in. */
export function toRouteDraft(
  city: { areaId: number; name: string },
  plan: { streets: unknown; maneuvers?: unknown; pathMeters: number; targetMeters: number },
  estimatedShareGain: number,
  loop: boolean,
): NewSavedRoute {
  const pathMeters = Math.max(1, Math.round(plan.pathMeters));
  return {
    areaId: city.areaId,
    cityName: city.name,
    name: defaultRouteName(city.name, pathMeters),
    pathMeters,
    targetMeters: Math.round(plan.targetMeters),
    shareGain: estimatedShareGain,
    loop,
    plan: { streets: plan.streets, maneuvers: plan.maneuvers } as SavedRoutePlan,
  };
}

type Streets = { features: { geometry: LineString | MultiLineString }[] };

/** Every point of the streets, in order, whatever their geometry type. */
function streetPoints(streets: Streets) {
  return streets.features.flatMap(({ geometry }) =>
    geometry.type === "LineString" ? geometry.coordinates : geometry.coordinates.flat(),
  );
}

/** The box the camera fits to show a whole route, or several; null without any point. */
export function routeBounds(streets: Streets): LngLatBounds | null {
  const points = streetPoints(streets);
  if (points.length === 0) return null;
  const lngs = points.map(([lng]) => lng!);
  const lats = points.map(([, lat]) => lat!);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

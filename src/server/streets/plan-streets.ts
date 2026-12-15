import polyline from "@mapbox/polyline";

import { PlanStreet, PointColumn } from "@/lib/coverage/plan-street";

import type { CityStreet } from "./city-street-files";

/**
 * Decimals kept of a street's coordinates on their way to the planner (about 0.1 m), as an encoded polyline: a
 * fifth of the bytes of the same points as GeoJSON, which was most of the database's network transfer (ADR 0065).
 */
export const PLAN_PATH_PRECISION = 6;

/** A city's streets as its planner takes them, for one runner: what they ran, without what they may not see. */
export function toPlanStreets(
  streets: readonly CityStreet[],
  areaId: number,
  isRun: (street: CityStreet) => boolean,
  isReported: (street: CityStreet) => boolean,
): PlanStreet[] {
  const points = new PointColumn(streets.length * 4);
  const planned: PlanStreet[] = [];
  for (const street of streets) {
    // Streets reported unreachable are left out altogether: approved for everyone, pending for their reporter.
    if (isReported(street)) continue;
    const path = polyline.decode(street.path, PLAN_PATH_PRECISION);
    if (path.length < 2) continue;
    // Encoded polylines are [lat, lng]; the planner expects [lng, lat].
    const places = path.map(([lat, lng]) => points.add(lng, lat));
    const countsForCoverage = street.areaId === areaId && street.countsForCoverage;
    // A neighbour's street and a connector count for nothing: only a street to run can be left to do.
    const covered = !countsForCoverage || isRun(street);
    const { id, lengthMeters, name } = street;
    planned.push(new PlanStreet(id, points, places[0]!, places.length, lengthMeters, covered, countsForCoverage, name));
  }
  return planned;
}

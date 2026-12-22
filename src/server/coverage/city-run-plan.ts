import "server-only";

import { isPlanStartAllowed, PLAN_START_MAX_DISTANCE_METERS } from "@/lib/coverage/plan-start";
import { toCoverageShare } from "@/lib/coverage/street-coverage";
import type { getServices } from "@/server/services";

type Services = Pick<ReturnType<typeof getServices>, "coverage">;

export type CityRunPlanRequest = {
  areaId: number;
  distanceKm: number;
  /** Changes the start among nearby unfinished streets on regenerate. */
  salt: number;
  loop: boolean;
  start?: { lat: number; lng: number };
  /** The neighbourhood whose streets come first. */
  zoneId?: number;
};

export type CityRunPlanFailure =
  | { error: "city_not_found" }
  | { error: "city_pending" }
  | { error: "start_too_far"; distanceMeters: number | null; maxMeters: number };

/**
 * A run route for one of the runner's cities: unfinished streets chained into one path. The phone and the web
 * both plan through here, so a route kept on one is the route the other would have drawn.
 */
export async function planCityRun(services: Services, userId: string, request: CityRunPlanRequest) {
  const cities = await services.coverage.listCityCoverage(userId);
  const city = cities.find((entry) => entry.areaId === request.areaId);
  if (!city) return { ok: false as const, failure: { error: "city_not_found" } satisfies CityRunPlanFailure };
  if (city.status !== "ready") {
    return { ok: false as const, failure: { error: "city_pending" } satisfies CityRunPlanFailure };
  }

  const { start } = request;
  if (start) {
    const distances = await services.coverage.listCityDistances(userId, start);
    const distanceMeters = distances.get(city.areaId) ?? Infinity;
    if (!isPlanStartAllowed(distanceMeters)) {
      const failure: CityRunPlanFailure = {
        error: "start_too_far",
        distanceMeters: Number.isFinite(distanceMeters) ? Math.round(distanceMeters) : null,
        maxMeters: PLAN_START_MAX_DISTANCE_METERS,
      };
      return { ok: false as const, failure };
    }
  }

  const share = toCoverageShare(city);
  const plan = await services.coverage.getRunPlanStreets(userId, city.areaId, request.distanceKm * 1000, {
    salt: request.salt,
    start,
    loop: request.loop,
    zoneId: request.zoneId,
  });
  const estimatedShareGain =
    city.totalMeters <= 0 ? 0 : Math.min(1 - (share ?? 0), plan.targetMeters / city.totalMeters);

  return { ok: true as const, city, share, plan, estimatedShareGain };
}

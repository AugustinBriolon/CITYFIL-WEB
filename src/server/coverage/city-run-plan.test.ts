import { describe, expect, it, vi } from "vitest";

import { PLAN_START_MAX_DISTANCE_METERS } from "@/lib/coverage/plan-start";
import type { CityCoverage } from "@/lib/coverage/street-coverage";

import { planCityRun } from "./city-run-plan";

const montreuil: CityCoverage = {
  areaId: 108310,
  name: "Montreuil",
  status: "ready",
  coveredMeters: 30_000,
  strictCoveredMeters: 30_000,
  totalMeters: 100_000,
  bounds: null,
};
const request = { areaId: montreuil.areaId, distanceKm: 8, salt: 0, loop: true };
const planned = {
  streets: { type: "FeatureCollection" as const, features: [] },
  targetMeters: 5_000,
  pathMeters: 8_100,
  jumpCount: 0,
  jumpMeters: 0,
  startsFromPosition: false,
  coversAll: false,
  maneuvers: [],
  zone: null,
};

function servicesWith(cities: CityCoverage[], distanceToCity = 0) {
  const getRunPlanStreets = vi.fn(async () => planned);
  const coverage = {
    listCityCoverage: async () => cities,
    listCityDistances: async () => new Map([[montreuil.areaId, distanceToCity]]),
    getRunPlanStreets,
  };
  return { services: { coverage } as unknown as Parameters<typeof planCityRun>[0], getRunPlanStreets };
}

describe("planCityRun", () => {
  it("plans in metres and estimates the share the run adds", async () => {
    const { services, getRunPlanStreets } = servicesWith([montreuil]);

    const result = await planCityRun(services, "ada", request);

    expect(result).toMatchObject({ ok: true, estimatedShareGain: 0.05 });
    expect(getRunPlanStreets).toHaveBeenCalledWith("ada", montreuil.areaId, 8_000, {
      salt: 0,
      start: undefined,
      loop: true,
      zoneId: undefined,
    });
  });

  it("asks for the neighbourhood's streets first when one is chosen", async () => {
    const { services, getRunPlanStreets } = servicesWith([montreuil]);

    await planCityRun(services, "ada", { ...request, zoneId: 7 });

    expect(getRunPlanStreets).toHaveBeenCalledWith(
      "ada",
      montreuil.areaId,
      8_000,
      expect.objectContaining({ zoneId: 7 }),
    );
  });

  it("never promises more than what is left of the city", async () => {
    const { services } = servicesWith([{ ...montreuil, coveredMeters: 98_000 }]);
    const result = await planCityRun(services, "ada", request);
    expect(result.ok && result.estimatedShareGain).toBeCloseTo(0.02);
  });

  it("refuses a city the runner does not have", async () => {
    const { services } = servicesWith([]);
    expect(await planCityRun(services, "ada", request)).toEqual({ ok: false, failure: { error: "city_not_found" } });
  });

  it("refuses a city whose streets are still importing", async () => {
    const { services } = servicesWith([{ ...montreuil, status: "pending" }]);
    expect(await planCityRun(services, "ada", request)).toEqual({ ok: false, failure: { error: "city_pending" } });
  });

  it("refuses a start too far from the city, and says how far it is", async () => {
    const { services, getRunPlanStreets } = servicesWith([montreuil], PLAN_START_MAX_DISTANCE_METERS + 1_000.4);

    const result = await planCityRun(services, "ada", { ...request, start: { lat: 48.9, lng: 2.6 } });

    expect(result).toEqual({
      ok: false,
      failure: {
        error: "start_too_far",
        distanceMeters: Math.round(PLAN_START_MAX_DISTANCE_METERS + 1_000.4),
        maxMeters: PLAN_START_MAX_DISTANCE_METERS,
      },
    });
    expect(getRunPlanStreets).not.toHaveBeenCalled();
  });
});

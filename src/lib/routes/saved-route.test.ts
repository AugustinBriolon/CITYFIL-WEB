import { describe, expect, it } from "vitest";

import fixture from "@tests/fixtures/saved-route.json";

import { newSavedRouteSchema, savedRoutePlanSchema } from "./saved-route";

describe("saved route contract", () => {
  // The iOS app decodes the same file in its own tests: the two clients cannot drift apart unnoticed.
  it("accepts the route both clients agree on", () => {
    expect(newSavedRouteSchema.safeParse(fixture).success).toBe(true);
  });

  it("keeps what the planner adds to a street beyond its kind", () => {
    const [street] = fixture.plan.streets.features;
    const plan = {
      streets: { ...fixture.plan.streets, features: [{ ...street, properties: { kind: "conquest", areaId: 1 } }] },
    };
    expect(savedRoutePlanSchema.parse(plan).streets.features[0]?.properties).toEqual({ kind: "conquest", areaId: 1 });
  });

  it("refuses a route with no street", () => {
    const plan = { streets: { type: "FeatureCollection", features: [] } };
    expect(savedRoutePlanSchema.safeParse(plan).success).toBe(false);
  });

  it("refuses a point outside the globe", () => {
    const plan = structuredClone(fixture.plan);
    plan.streets.features[0]!.geometry.coordinates[0] = [2.44, 91] as never;
    expect(savedRoutePlanSchema.safeParse(plan).success).toBe(false);
  });

  it("refuses a plan far larger than any run", () => {
    const coordinates = Array.from({ length: 20_001 }, (_, index) => [2 + index * 1e-6, 48]);
    const plan = {
      streets: {
        type: "FeatureCollection",
        features: [
          { type: "Feature", properties: { kind: "conquest" }, geometry: { type: "LineString", coordinates } },
        ],
      },
    };
    expect(savedRoutePlanSchema.safeParse(plan).success).toBe(false);
  });

  it("refuses a street carrying megabytes beyond its kind", () => {
    const [street] = fixture.plan.streets.features;
    const properties = { kind: "conquest", padding: "x".repeat(2_000_000) };
    const plan = { streets: { ...fixture.plan.streets, features: [{ ...street, properties }] } };
    expect(savedRoutePlanSchema.safeParse(plan).success).toBe(false);
  });

  it("accepts a plan at the point cap with every turn named", () => {
    const coordinates = Array.from({ length: 20_000 }, (_, index) => [
      2.123456789012345 + index * 1e-9,
      48.12345678901234,
    ]);
    const maneuvers = Array.from({ length: 2_000 }, (_, index) => ({ type: "left", name: "n".repeat(200), index }));
    const plan = {
      streets: {
        type: "FeatureCollection",
        features: [
          { type: "Feature", properties: { kind: "conquest" }, geometry: { type: "LineString", coordinates } },
        ],
      },
      maneuvers,
    };
    expect(savedRoutePlanSchema.safeParse(plan).success).toBe(true);
  });

  it("refuses an empty name", () => {
    expect(newSavedRouteSchema.safeParse({ ...fixture, name: "   " }).success).toBe(false);
  });
});

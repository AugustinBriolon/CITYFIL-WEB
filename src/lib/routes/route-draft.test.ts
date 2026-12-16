import { describe, expect, it } from "vitest";

import fixture from "@tests/fixtures/saved-route.json";

import { defaultRouteName, routeBounds, routeMinutes, toRouteDraft } from "./route-draft";
import { newSavedRouteSchema, savedRoutePlanSchema } from "./saved-route";

const plan = savedRoutePlanSchema.parse(fixture.plan);

describe("route draft", () => {
  it("names a route after its city and length", () => {
    expect(defaultRouteName("Montreuil", 8_740)).toBe("Montreuil · 8.7 km");
  });

  it("tells the time at six minutes a kilometre", () => {
    expect(routeMinutes(8_700)).toBe(52);
  });

  it("turns a fresh plan into something that can be saved as is", () => {
    const draft = toRouteDraft(
      { areaId: 108310, name: "Montreuil" },
      { ...plan, pathMeters: 2140.4, targetMeters: 1629.6 },
      0.012,
      true,
    );
    expect(newSavedRouteSchema.safeParse(draft).success).toBe(true);
    expect(draft).toMatchObject({ pathMeters: 2140, targetMeters: 1630, name: "Montreuil · 2.1 km", loop: true });
  });

  it("frames every street of the route, multi-part ones included", () => {
    expect(routeBounds(plan.streets)).toEqual([
      [2.4412, 48.8612],
      [2.4456, 48.8634],
    ]);
  });
});

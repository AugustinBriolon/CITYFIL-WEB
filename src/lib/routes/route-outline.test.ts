import { describe, expect, it } from "vitest";

import fixture from "@tests/fixtures/saved-route.json";

import { groupByCity, outlinePath, toRouteLines } from "./route-outline";
import type { SavedRouteOutline, SavedRouteSummary } from "./saved-route";

const route = fixture as unknown as SavedRouteSummary;

const pointsOf = (path: string) =>
  path
    .split(/[ML]/)
    .filter(Boolean)
    .map((point) => point.split(" ").map(Number) as [number, number]);

describe("route outline", () => {
  it("draws every line of the route inside its square", () => {
    const path = outlinePath(route.outline, 56, 8);
    expect(path.match(/M/g)).toHaveLength(3);
    for (const [x, y] of pointsOf(path)) {
      expect(x).toBeGreaterThanOrEqual(8);
      expect(x).toBeLessThanOrEqual(48);
      expect(y).toBeGreaterThanOrEqual(8);
      expect(y).toBeLessThanOrEqual(48);
    }
  });

  it("keeps the shape of the ground: 100 m east is as long as 100 m north", () => {
    const north = 0.0009;
    const east = north / Math.cos((60 * Math.PI) / 180);
    const corner: SavedRouteOutline = {
      type: "MultiLineString",
      coordinates: [
        [
          [10, 60 - north / 2],
          [10, 60 + north / 2],
          [10 + east, 60 + north / 2],
        ],
      ],
    };
    const [south, turn, end] = pointsOf(outlinePath(corner, 100, 0));
    expect(south![1] - turn![1]).toBeCloseTo(100, 0);
    expect(end![0] - turn![0]).toBeCloseTo(100, 0);
  });

  it("draws a route that never leaves its point without breaking", () => {
    const still: SavedRouteOutline = {
      type: "MultiLineString",
      coordinates: [
        [
          [2, 48],
          [2, 48],
        ],
      ],
    };
    expect(outlinePath(still, 56, 8)).toBe("M28.0 28.0L28.0 28.0");
  });

  it("groups routes by city, the newest route's city first", () => {
    const paris = { ...route, id: "b", areaId: 7444, cityName: "Paris" };
    const groups = groupByCity([paris, route, { ...paris, id: "c" }]);
    expect(groups.map((city) => [city.cityName, city.routes.map(({ id }) => id)])).toEqual([
      ["Paris", ["b", "c"]],
      ["Montreuil", [route.id]],
    ]);
  });

  it("makes one line per route for the map", () => {
    expect(toRouteLines([route, route]).features.map(({ geometry }) => geometry)).toEqual([
      route.outline,
      route.outline,
    ]);
  });
});

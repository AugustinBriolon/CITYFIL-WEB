import { describe, expect, it } from "vitest";

import { distanceMeters } from "@/lib/coverage/run-plan-route";

import { climbOf, sampleLine, terrainOf } from "./route-climb";

describe("sampleLine", () => {
  it("spaces points evenly across the corners and keeps both ends", () => {
    const line = [
      [2, 48],
      [2.001, 48],
      [2.001, 48.002],
    ];
    const samples = sampleLine(line, 50);
    expect(samples[0]).toEqual(line[0]);
    expect(samples.at(-1)).toEqual(line[2]);
    const total = distanceMeters(line[0]!, line[1]!) + distanceMeters(line[1]!, line[2]!);
    expect(samples).toHaveLength(Math.floor(total / 50) + 2);
    expect(distanceMeters(samples[2]!, samples[3]!)).toBeGreaterThan(0);
  });
});

describe("climbOf", () => {
  it("adds the rises, not the descents", () => {
    expect(climbOf([100, 110, 120, 105, 115])).toEqual({ climbMeters: 30, lowestMeters: 100, highestMeters: 120 });
  });

  it("does not count the height model's noise as a climb", () => {
    expect(climbOf([50, 51, 50, 52, 50, 51, 50]).climbMeters).toBe(0);
  });

  it("counts a long gentle rise whole, small dips included", () => {
    expect(climbOf([10, 12, 11, 14, 13, 16, 18]).climbMeters).toBe(8);
  });
});

it("says how hilly a loop is by metres climbed per kilometre", () => {
  expect([terrainOf(30, 10_000), terrainOf(100, 10_000), terrainOf(200, 10_000)]).toEqual(["flat", "rolling", "hilly"]);
});

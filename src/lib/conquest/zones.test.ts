import { describe, expect, it } from "vitest";

import { isZoneConquered, largestTerritory, zoneCount } from "./zones";

describe("neighbourhoods", () => {
  it("splits a city by its street length, and leaves a small one whole", () => {
    expect([9_000, 14_999, 15_000, 32_000, 111_000, 1_529_000].map(zoneCount)).toEqual([1, 1, 2, 3, 11, 153]);
  });

  it("are conquered at 95 %, never when they have no street", () => {
    expect(isZoneConquered({ strictCoveredMeters: 9_500, totalMeters: 10_000 })).toBe(true);
    expect(isZoneConquered({ strictCoveredMeters: 9_499, totalMeters: 10_000 })).toBe(false);
    expect(isZoneConquered({ strictCoveredMeters: 0, totalMeters: 0 })).toBe(false);
  });

  it("form a territory only while they touch", () => {
    const zones = [1, 2, 3, 4, 5].map((id) => ({ id, totalMeters: id * 1_000 }));

    // 1-2-3 in a chain, 4 and 5 apart; 9 is not conquered, so it joins nothing.
    expect(
      largestTerritory(zones, [
        [1, 2],
        [2, 3],
        [3, 9],
        [9, 5],
      ]),
    ).toEqual({ zones: 3, meters: 6_000 });
    expect(largestTerritory(zones, [])).toEqual({ zones: 1, meters: 5_000 });
    expect(largestTerritory([], [])).toEqual({ zones: 0, meters: 0 });
  });
});

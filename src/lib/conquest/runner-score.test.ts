import { describe, expect, it } from "vitest";

import { earnedBadges } from "./badges";
import { exploredCommunes, rankRunnersByMeters, uniqueStreetMeters } from "./runner-score";

describe("uniqueStreetMeters", () => {
  it("counts a kilometre the same in a small commune and in a large city", () => {
    const commune = [{ areaId: 1, coveredMeters: 10_000 }]; // 10 km of an 18 km commune
    const city = [{ areaId: 2, coveredMeters: 10_000 }]; // 10 km of a 300 km city
    expect(uniqueStreetMeters(commune)).toBe(uniqueStreetMeters(city));
    const stats = (cities: typeof commune) => ({
      uniqueMeters: uniqueStreetMeters(cities),
      communesExplored: exploredCommunes(cities),
      season: null,
      completedCities: [],
    });
    expect(earnedBadges(stats(commune))).toEqual(earnedBadges(stats(city)));
  });

  it("sums every city and ignores negative noise", () => {
    expect(
      uniqueStreetMeters([
        { areaId: 1, coveredMeters: 1_500 },
        { areaId: 2, coveredMeters: 2_500 },
        { areaId: 3, coveredMeters: -1 },
      ]),
    ).toBe(4_000);
  });
});

describe("exploredCommunes", () => {
  it("counts a commune from one credited kilometre", () => {
    expect(
      exploredCommunes([
        { areaId: 1, coveredMeters: 999 },
        { areaId: 2, coveredMeters: 1_000 },
        { areaId: 3, coveredMeters: 40_000 },
      ]),
    ).toBe(2);
  });
});

describe("rankRunnersByMeters", () => {
  const field = [
    { userId: "b", meters: 5_000 },
    { userId: "a", meters: 5_000 },
    { userId: "c", meters: 9_000 },
  ];

  it("orders by metres and breaks ties on id", () => {
    const { top } = rankRunnersByMeters(field, "a", 10);
    expect(top.map(({ userId, rank }) => [userId, rank])).toEqual([
      ["c", 1],
      ["a", 2],
      ["b", 3],
    ]);
  });

  it("cuts to the limit and still reports the viewer beyond it", () => {
    const window = rankRunnersByMeters(field, "b", 1);
    expect(window.top.map((runner) => runner.userId)).toEqual(["c"]);
    expect(window.you).toMatchObject({ userId: "b", rank: 3 });
    expect(window.total).toBe(3);
  });

  it("leaves runners at 0 m out, and puts such a viewer past the last place, uncounted", () => {
    const window = rankRunnersByMeters(
      [...field, { userId: "idle", meters: 0 }, { userId: "me", meters: 4 }],
      "me",
      10,
    );
    expect(window.you).toEqual({ userId: "me", meters: 0, rank: 4 });
    expect(window.total).toBe(3);
    expect(window.top.map((runner) => runner.userId)).toEqual(["c", "a", "b"]);
  });
});

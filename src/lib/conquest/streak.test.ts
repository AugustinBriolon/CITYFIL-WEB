import { describe, expect, it } from "vitest";

import { currentStreak, streakOf, weekOf } from "./streak";

describe("weekly streak", () => {
  it("starts weeks on Monday, UTC", () => {
    expect(weekOf(new Date("2026-12-21T00:00:00Z"))).toBe("2026-12-21");
    expect(weekOf(new Date("2026-12-27T23:59:59Z"))).toBe("2026-12-21");
    expect(weekOf(new Date("2027-01-01T12:00:00Z"))).toBe("2026-12-28");
  });

  it("counts back from the latest week until one is missing", () => {
    expect(streakOf(["2026-12-07", "2026-12-21", "2026-12-14", "2026-11-23", "2026-12-14"])).toEqual({
      weeks: 3,
      lastWeek: "2026-12-21",
    });
    expect(streakOf([])).toEqual({ weeks: 0, lastWeek: null });
  });

  it("lives through the week that has yet to be won, and ends with the one that was not", () => {
    const stored = { weeks: 3, lastWeek: "2026-12-14" };

    expect(currentStreak(stored, new Date("2026-12-20T20:00:00Z"))).toEqual({ weeks: 3, doneThisWeek: true });
    expect(currentStreak(stored, new Date("2026-12-27T20:00:00Z"))).toEqual({ weeks: 3, doneThisWeek: false });
    expect(currentStreak(stored, new Date("2026-12-28T00:00:00Z"))).toEqual({ weeks: 0, doneThisWeek: false });
    expect(currentStreak({ weeks: 0, lastWeek: null }, new Date())).toEqual({ weeks: 0, doneThisWeek: false });
  });
});

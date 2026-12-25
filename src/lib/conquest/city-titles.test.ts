import { describe, expect, it } from "vitest";

import { isCityComplete, keeperSeason, pickCityTitles, type ConquestRecord } from "./city-titles";

const t = (iso: string) => new Date(iso);

function row(userId: string, completedAt: string, completionDistanceMeters: number): ConquestRecord {
  return { userId, completedAt: t(completedAt), completionDistanceMeters };
}

describe("isCityComplete", () => {
  it("rejects missing and partial coverage", () => {
    expect(isCityComplete(null)).toBe(false);
    expect(isCityComplete(0.998)).toBe(false);
  });

  it("accepts a finished city including float slack", () => {
    expect(isCityComplete(0.999)).toBe(true);
    expect(isCityComplete(1)).toBe(true);
  });
});

describe("keeperSeason", () => {
  it("is the UTC month containing now", () => {
    expect(keeperSeason(t("2026-10-06T09:00:00Z"))).toEqual({
      start: t("2026-10-01T00:00:00Z"),
      end: t("2026-11-01T00:00:00Z"),
      id: "2026-10",
    });
  });
});

describe("pickCityTitles", () => {
  const ada = row("ada", "2026-01-01T00:00:00Z", 80_000);
  const grace = row("grace", "2026-02-01T00:00:00Z", 40_000);
  const katherine = row("katherine", "2026-03-01T00:00:00Z", 40_000);

  it("returns empty titles when nobody has finished", () => {
    expect(pickCityTitles([], new Map())).toEqual({
      founderUserId: null,
      keeperUserId: null,
      conquerorUserIds: [],
    });
  });

  it("gives Founder to the earliest 100% and Conqueror order to the fewest kilometres", () => {
    const titles = pickCityTitles([ada, grace, katherine], new Map());
    expect(titles.founderUserId).toBe("ada");
    expect(titles.conquerorUserIds).toEqual(["grace", "katherine", "ada"]);
    expect(titles.keeperUserId).toBeNull();
  });

  it("gives Keeper to whoever ran the most streets this month, finished city or not", () => {
    const month = new Map([
      ["ada", 1_100],
      ["newcomer", 5_000],
    ]);
    expect(pickCityTitles([ada, grace], month).keeperUserId).toBe("newcomer");
    expect(pickCityTitles([], month)).toEqual({ founderUserId: null, keeperUserId: "newcomer", conquerorUserIds: [] });
  });

  it("leaves Keeper open under a kilometre, and breaks a tie on id", () => {
    expect(pickCityTitles([ada], new Map([["ada", 999]])).keeperUserId).toBeNull();
    const tie = new Map([
      ["grace", 2_000],
      ["ada", 2_000],
    ]);
    expect(pickCityTitles([], tie).keeperUserId).toBe("ada");
  });
});

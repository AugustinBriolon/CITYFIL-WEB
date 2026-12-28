import { describe, expect, it } from "vitest";

import type { CityCoverage } from "@/lib/coverage/street-coverage";

import { cityConquests, stravaNote } from "./city-conquests";

function city(areaId: number, name: string, coveredMeters: number, status: CityCoverage["status"] = "ready") {
  return { areaId, name, status, coveredMeters, strictCoveredMeters: 0, totalMeters: 100_000, bounds: null };
}

describe("cityConquests", () => {
  it("lists every city the run conquered streets in, the most first", () => {
    const before = [city(1, "Colombes", 33_000), city(2, "Bois-Colombes", 11_000), city(3, "Paris", 500)];
    const after = [city(1, "Colombes", 33_300), city(2, "Bois-Colombes", 12_000), city(3, "Paris", 500)];

    expect(cityConquests(before, after)).toEqual([
      { areaId: 2, name: "Bois-Colombes", share: 0.12, gain: 0.01 },
      { areaId: 1, name: "Colombes", share: 0.333, gain: 0.003 },
    ]);
  });

  it("leaves out a grazed street, and a city still importing", () => {
    expect(cityConquests([city(1, "Colombes", 1_000)], [city(1, "Colombes", 1_030)])).toEqual([]);
    expect(cityConquests([], [city(2, "Paris", 900, "pending")])).toEqual([]);
  });
});

describe("stravaNote", () => {
  const cities = [
    { areaId: 1, name: "Colombes", share: 0.3429, gain: 0.0031 },
    { areaId: 2, name: "Bois-Colombes", share: 0.12, gain: 0.00005 },
  ];

  it("writes one line per city, without a gain that would read 0", () => {
    expect(stravaNote(cities, "en")).toBe(
      "👑 Colombes: 34.2% of its streets conquered (+0.31%)\n👑 Bois-Colombes: 12.0% of its streets conquered\ncityfil.run",
    );
  });

  it("speaks French to a French app", () => {
    expect(stravaNote(cities, "fr").replace(/\s/g, " ")).toBe(
      "👑 Colombes : 34,2 % des rues conquises (+0,31 %) 👑 Bois-Colombes : 12,0 % des rues conquises cityfil.run",
    );
  });
});

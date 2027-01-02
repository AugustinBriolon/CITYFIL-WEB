import { describe, expect, it } from "vitest";

import type { CityPageData } from "@/server/cities/public-city-pages";

import { cityCopy } from "./city-copy";

const page = (areaId: number, name: string, places: CityPageData["places"] = []): CityPageData => ({
  city: {
    areaId,
    slug: "x",
    name,
    inseeCode: "76351",
    countryCode: "FR",
    streetLengthMeters: 518_000,
    streetCount: 1_900,
    updatedAt: "2026-12-09T09:00:00.000Z",
    department: null,
    indexable: true,
  },
  runsToFinish: 52,
  streets: { items: [] },
  neighbours: [],
  board: { total: 0, entries: [], founder: null, conqueror: null, keeper: null },
  places,
  guide: null,
});
const plain = (text: string) => text.replace(/\s/g, " ");

describe("cityCopy", () => {
  it("merges the article of a city's name with the word before it, everywhere", () => {
    const words = JSON.stringify(cityCopy(page(1, "Le Havre")));
    expect(words).toContain("Courir au Havre");
    expect(words).toContain("Les rues du Havre");
    expect(words).not.toMatch(/(à|de) Le Havre/);
  });

  it("keeps the street figures in the snippet of one half of the cities", () => {
    expect(plain(cityCopy(page(1, "Arles")).metaTitle)).toBe("Courir à Arles : 518 km de rues à découvrir · Cityfil");
  });

  it("says where to run in the snippet of the other half, naming its places", () => {
    const park = { kind: "park" as const, name: "Jardin d'Été", pathMeters: 2_000, areaSquareMeters: 30_000 };
    const copy = cityCopy(page(2, "Arles", [park]));
    expect(plain(copy.metaTitle)).toBe("Où courir à Arles : parcs et parcours de 5, 10 et 15 km · Cityfil");
    expect(copy.metaDescription).toContain("Jardin d'Été");

    const without = cityCopy(page(2, "Arles"));
    expect(plain(without.metaTitle)).toBe("Où courir à Arles : parcours de 5, 10 et 15 km · Cityfil");
    expect(without.metaDescription).toContain("trois boucles");
  });
});

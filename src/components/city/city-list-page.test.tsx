import { describe, expect, it } from "vitest";

import type { CityListing } from "@/server/cities/public-city-pages";

import { departmentDirectory, groupByDepartment, largestCities } from "./city-list-page";

const city = (slug: string, km: number, department: CityListing["department"]): CityListing => ({
  areaId: km,
  slug,
  name: slug,
  inseeCode: null,
  countryCode: department ? "FR" : "NL",
  streetLengthMeters: km * 1000,
  streetCount: 100,
  updatedAt: "2026-12-09T00:00:00.000Z",
  department,
  indexable: true,
});

const hautsDeSeine = { code: "92", name: "Hauts-de-Seine", slug: "hauts-de-seine-92" };
const cities = [
  city("colombes", 111, hautsDeSeine),
  city("nanterre", 150, hautsDeSeine),
  city("paris", 1531, { code: "75", name: "Paris", slug: "paris-75" }),
  city("amsterdam", 2117, null),
];

describe("hub lists", () => {
  it("lists each département once with its city count, alphabetically", () => {
    expect(departmentDirectory(cities)).toEqual([
      { name: "Hauts-de-Seine (92)", href: "/fr/courir/departement/hauts-de-seine-92", cityCount: 2 },
      { name: "Paris (75)", href: "/fr/courir/departement/paris-75", cityCount: 1 },
    ]);
  });

  it("keeps the largest street networks and groups cities outside France apart", () => {
    expect(largestCities(cities, 2).map(({ slug }) => slug)).toEqual(["amsterdam", "paris"]);
    expect(groupByDepartment(cities.filter((entry) => !entry.department))).toEqual([
      { title: "Hors de France", href: undefined, cities: [cities[3]] },
    ]);
  });
});

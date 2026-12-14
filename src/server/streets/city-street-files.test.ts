import { describe, expect, it } from "vitest";

import { decodeCityStreets, encodeCityStreets, type CityStreets } from "./city-street-files";

const streets: CityStreets = {
  version: "1:abc",
  streets: [
    {
      id: 1,
      areaId: 91738,
      osmWayId: 10,
      path: "_p~iF~ps|U_ulLnnqC",
      lengthMeters: 42.5,
      countsForCoverage: true,
      name: "Rue Longue",
    },
    { id: 2, areaId: 91775, osmWayId: 11, path: "_p~iF~ps|U", lengthMeters: 8, countsForCoverage: false, name: null },
  ],
};

describe("city street files", () => {
  it("reads back what it wrote", () => {
    expect(decodeCityStreets(encodeCityStreets(streets))).toEqual(streets);
  });

  it("refuses a file that is not a city's streets", () => {
    expect(() => decodeCityStreets(encodeCityStreets({ version: "1:abc" } as CityStreets))).toThrow();
  });
});

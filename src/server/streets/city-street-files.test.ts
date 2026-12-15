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
  it("reads back what it wrote", async () => {
    expect(await decodeCityStreets(encodeCityStreets(streets))).toEqual(streets);
  });

  it("reads a city without a street", async () => {
    const empty = { version: "1:abc", streets: [] };

    expect(await decodeCityStreets(encodeCityStreets(empty))).toEqual(empty);
  });

  it("reads names holding the file's own punctuation, and a file longer than one read", async () => {
    const named = ['Rue "du {Four}", \\', "},{", "Allée de l’Œuvre", "[]}", "\\"];
    const many = {
      version: "1:abc",
      streets: Array.from({ length: 5_000 }, (_, id) => ({ ...streets.streets[0]!, id, name: named[id % 5]! })),
    };

    expect(await decodeCityStreets(encodeCityStreets(many))).toEqual(many);
  });

  it("refuses a file that is not a city's streets", async () => {
    await expect(decodeCityStreets(encodeCityStreets({ version: "1:abc" } as CityStreets))).rejects.toThrow();
    const broken = { version: "1:abc", streets: [{ id: 1 }] } as unknown as CityStreets;
    await expect(decodeCityStreets(encodeCityStreets(broken))).rejects.toThrow();
  });

  it("refuses a file cut short", async () => {
    const whole = encodeCityStreets(streets);

    await expect(decodeCityStreets(whole.subarray(0, whole.length - 20))).rejects.toThrow();
  });
});

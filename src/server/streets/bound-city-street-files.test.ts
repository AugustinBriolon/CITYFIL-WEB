import { afterEach, describe, expect, it } from "vitest";

import { createBoundCityStreetFiles, findStreetBucket, type StreetBucket } from "./bound-city-street-files";
import type { CityStreets } from "./city-street-files";

const streets: CityStreets = {
  version: "1:abc",
  streets: [
    { id: 1, areaId: 91738, osmWayId: 10, path: "_p~iF", lengthMeters: 42.5, countsForCoverage: true, name: null },
  ],
};

function memoryBucket() {
  const objects = new Map<string, Uint8Array>();
  const bucket: StreetBucket = {
    get: async (key) => {
      const value = objects.get(key);
      return value ? { arrayBuffer: async () => Uint8Array.from(value).buffer } : null;
    },
    put: async (key, value) => objects.set(key, value),
  };
  return { bucket, objects };
}

describe("bound city street files", () => {
  it("writes a city's file where the HTTP client keeps it, and reads it back", async () => {
    const { bucket, objects } = memoryBucket();
    const files = createBoundCityStreetFiles(bucket);

    await files.write(91738, streets);

    expect([...objects.keys()]).toEqual(["city-streets/91738.json.gz"]);
    expect(await files.read(91738)).toEqual(streets);
    expect(await files.read(1)).toBeNull();
  });
});

describe("findStreetBucket", () => {
  const context = Symbol.for("__cloudflare-context__");
  const scope = globalThis as unknown as Record<symbol, unknown>;
  afterEach(() => void delete scope[context]);

  it("finds the bucket bound to the Worker, and none on another host", () => {
    expect(findStreetBucket()).toBeUndefined();

    const { bucket } = memoryBucket();
    scope[context] = { env: { CITY_STREETS: bucket } };

    expect(findStreetBucket()).toBe(bucket);
  });
});

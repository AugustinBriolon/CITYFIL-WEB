import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { loadPlanSegments, NO_COVERED_SEGMENTS } from "@/server/repositories/coverage-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const areas = createAreaRepository(database);

const LATITUDE = 48.05;
/** A city 0.1° wide from `west`, with one street; `from` and `to` are its ends' longitudes. */
const city = (osmRelationId: number, west: number, from: number, to: number): AreaImport => ({
  osmRelationId,
  name: `City ${osmRelationId}`,
  adminLevel: 8,
  boundaryLines: [
    [
      [west, 48],
      [west + 0.1, 48],
      [west + 0.1, 48.1],
      [west, 48.1],
      [west, 48],
    ],
  ],
  streets: [
    {
      osmWayId: osmRelationId,
      name: "Main Street",
      highway: "residential",
      coordinates: [
        [from, LATITUDE],
        [to, LATITUDE],
      ],
    },
  ],
});

/** Metres of the neighbour's street a plan from this longitude can use. */
async function neighbourMeters(lng: number) {
  const segments = await loadPlanSegments(database, 1, NO_COVERED_SEGMENTS, null, { lng, lat: LATITUDE });
  return segments
    .filter((segment) => segment.coordinates.every(([x]) => x! >= 2.1))
    .reduce((sum, segment) => sum + segment.lengthMeters, 0);
}

describe("neighbouring streets around a start", () => {
  beforeEach(async () => {
    await testDatabase.reset();
    await areas.replaceArea(city(1, 2, 2.01, 2.1));
    await areas.replaceArea(city(2, 2.1, 2.1, 2.15));
  });
  afterAll(() => testDatabase.close());

  it("reach further than the boundary's own band for a start near the edge, inside as outside", async () => {
    const [inside, outside, middle] = [
      await neighbourMeters(2.095),
      await neighbourMeters(2.105),
      await neighbourMeters(2.05),
    ];

    // The band along the boundary: 0.003° of longitude, about 220 m.
    expect(middle).toBeLessThan(300);
    // 0.015° past the boundary from inside, 0.025° from outside.
    expect(inside).toBeGreaterThan(1_000);
    expect(outside).toBeGreaterThan(1_700);
  });
});

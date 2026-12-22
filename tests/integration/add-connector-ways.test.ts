import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createAreaRepository, addConnectorWays, type AreaImport } from "@/server/repositories/area-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const areas = createAreaRepository(database);

const line = (latitude: number) => [
  [2.001, latitude],
  [2.009, latitude],
];
const city: AreaImport = {
  osmRelationId: 2002,
  name: "Trackville",
  adminLevel: 8,
  boundaryLines: [
    [
      [2.0, 48.0],
      [2.01, 48.0],
      [2.01, 48.01],
      [2.0, 48.01],
      [2.0, 48.0],
    ],
  ],
  streets: [
    { osmWayId: 1, name: "Main Street", highway: "residential", coordinates: line(48.005) },
    { osmWayId: 2, name: null, highway: "footway", countsForCoverage: false, coordinates: line(48.0051) },
    { osmWayId: 3, name: null, highway: "footway", countsForCoverage: false, coordinates: line(48.008) },
  ],
};

async function waysLeft() {
  const rows = await database.$client`
    SELECT DISTINCT osm_way_id::int AS id FROM street_segments WHERE area_id = ${city.osmRelationId} ORDER BY id
  `;
  return rows.map((row) => row.id);
}

const track = {
  osmWayId: 9,
  name: null,
  highway: "track",
  countsForCoverage: false,
  coordinates: [
    [2.005, 48.005],
    [2.005, 48.02],
  ],
};

describe("adding connectors to an imported city", () => {
  beforeEach(() => testDatabase.reset());
  afterAll(() => testDatabase.close());

  const cityRow = async () => {
    const [row] = await database.$client`
      SELECT street_length_meters, updated_at FROM areas WHERE osm_relation_id = ${city.osmRelationId}
    `;
    return row!;
  };

  it("adds the ways it lacks, cut at the boundary, once, and leaves streets and length alone", async () => {
    await areas.replaceArea(city);
    const before = await cityRow();

    const added = await addConnectorWays(database, city.osmRelationId, [
      track,
      { ...track, osmWayId: 2, highway: "footway" },
    ]);

    // 0.005 degrees of latitude inside the city, in pieces of 50 m at most; way 2 was there already.
    expect(added).toBe(12);
    await expect(waysLeft()).resolves.toEqual([1, 2, 3, 9]);
    const after = await cityRow();
    expect(after.street_length_meters).toBe(before.street_length_meters);
    expect(after.updated_at).not.toEqual(before.updated_at);
    await expect(addConnectorWays(database, city.osmRelationId, [track])).resolves.toBe(0);
  });

  it("refuses a street that counts, and leaves out a city that is not imported", async () => {
    await areas.replaceArea(city);
    await expect(
      addConnectorWays(database, city.osmRelationId, [{ ...track, countsForCoverage: true }]),
    ).rejects.toThrow("Only connectors");
    await expect(addConnectorWays(database, 9999, [track])).resolves.toBe(0);
    await expect(waysLeft()).resolves.toEqual([1, 2, 3]);
  });
});

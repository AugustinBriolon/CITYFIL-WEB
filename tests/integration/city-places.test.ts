import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createAreaRepository, type AreaStreet } from "@/server/repositories/area-repository";
import type { CityPlace } from "@/lib/cities/city-places";
import { createCityPlaceRepository, type PlaceShape } from "@/server/repositories/city-place-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const areas = createAreaRepository(testDatabase.database);
const places = createCityPlaceRepository(testDatabase.database);

const CITY = 3001;
const square = (west: number, south: number, size: number): [number, number][] => [
  [west, south],
  [west + size, south],
  [west + size, south + size],
  [west, south + size],
  [west, south],
];

const STREETS: AreaStreet[] = [
  {
    osmWayId: 1,
    name: null,
    highway: "footway",
    coordinates: [
      [2.001, 48.002],
      [2.003, 48.002],
    ],
  },
  {
    osmWayId: 2,
    name: "Chemin de Halage",
    highway: "path",
    coordinates: [
      [2.001, 48.009],
      [2.009, 48.009],
    ],
  },
  {
    osmWayId: 3,
    name: "Rue Loin",
    highway: "residential",
    coordinates: [
      [2.006, 48.005],
      [2.009, 48.005],
    ],
  },
  {
    osmWayId: 4,
    name: "Quai",
    highway: "residential",
    coordinates: [
      [2.001, 48.0092],
      [2.009, 48.0092],
    ],
  },
];

/** A 0.01° city: a footpath across a park in its south-west, a towpath in its north, a street far from both. */
async function importCity() {
  await areas.replaceArea({
    osmRelationId: CITY,
    name: "Parcville",
    adminLevel: 8,
    inseeCode: null,
    countryCode: "FR",
    boundaryLines: [square(2.0, 48.0, 0.01)],
    streets: STREETS,
  });
}

beforeEach(async () => {
  await testDatabase.reset();
});

afterAll(async () => {
  await testDatabase.close();
});

describe("city places", () => {
  it("lists a city as pending until its places are read, even when it has none", async () => {
    await importCity();
    expect(await places.listPending(10)).toEqual([{ areaId: CITY, name: "Parcville" }]);
    await places.replace(CITY, []);
    expect(await places.listPending(10)).toEqual([]);
    expect(await places.list(CITY)).toEqual([]);
  });

  it("measures the paths inside a park and the car-free paths along a waterway", async () => {
    await importCity();
    await places.replace(CITY, [
      // One park drawn as two ways that close a ring together, as a multipolygon's outer members do.
      { kind: "park", name: "Grand Parc", lines: [square(2.0005, 48.001, 0.003).slice(0, 3)] },
      { kind: "park", name: "Grand Parc", lines: [square(2.0005, 48.001, 0.003).slice(2)] },
      {
        kind: "water",
        name: "La Seine",
        lines: [
          [
            [2.0, 48.0095],
            [2.01, 48.0095],
          ],
        ],
      },
    ]);

    const byName = new Map((await places.list(CITY)).map((place) => [place.name, place]));
    const park = byName.get("Grand Parc");
    // 0.002° of longitude at 48° N is about 149 m; the 0.003° square about 7.4 ha.
    expect(park?.pathMeters).toBeGreaterThan(140);
    expect(park?.pathMeters).toBeLessThan(160);
    expect(park?.areaSquareMeters).toBeGreaterThan(70_000);
    expect(park?.areaSquareMeters).toBeLessThan(80_000);

    const river = byName.get("La Seine");
    // The towpath (about 596 m) counts; the quay beside it is a street with cars and does not.
    expect(river?.areaSquareMeters).toBeNull();
    expect(river?.pathMeters).toBeGreaterThan(570);
    expect(river?.pathMeters).toBeLessThan(620);
  });

  it("replaces the places of a city whole, and leaves the date its pages show alone", async () => {
    await importCity();
    const updatedAt = async () =>
      (
        await testDatabase.database.execute<{ updated_at: string }>(
          sql`SELECT updated_at::text AS updated_at FROM areas WHERE osm_relation_id = ${CITY}`,
        )
      )[0]?.updated_at;
    const before = await updatedAt();
    await places.replace(CITY, [
      {
        kind: "water",
        name: "Canal",
        lines: [
          [
            [2.0, 48.0095],
            [2.01, 48.0095],
          ],
        ],
      },
    ]);
    await places.replace(CITY, [
      {
        kind: "water",
        name: "La Seine",
        lines: [
          [
            [2.0, 48.0095],
            [2.01, 48.0095],
          ],
        ],
      },
    ]);
    expect((await places.list(CITY)).map(({ name }) => name)).toEqual(["La Seine"]);
    expect(await updatedAt()).toBe(before);
  });

  it("measures an archived city on streets held for the time of the measure, as it did on its own", async () => {
    const shapes: PlaceShape[] = [
      { kind: "park", name: "Grand Parc", lines: [square(2.0005, 48.001, 0.003)] },
      {
        kind: "water",
        name: "La Seine",
        lines: [
          [
            [2.0, 48.0095],
            [2.01, 48.0095],
          ],
        ],
      },
    ];
    const byName = (list: CityPlace[] | null) => [...(list ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    await importCity();
    expect(await places.archivedBox(CITY)).toBeNull();
    expect(await places.measureArchived(CITY, shapes, STREETS, { write: true })).toBeNull();
    await places.replace(CITY, shapes);
    const own = byName(await places.list(CITY));
    expect(own.every(({ pathMeters }) => pathMeters > 100)).toBe(true);

    expect(await areas.archiveCityStreets(CITY)).toBe(true);
    // The fault repaired: measured once its streets are gone, every place is 0 m long.
    await places.replace(CITY, shapes);
    expect((await places.list(CITY)).every(({ pathMeters }) => pathMeters === 0)).toBe(true);

    const box = await places.archivedBox(CITY);
    expect(box?.west).toBeCloseTo(2.0);
    expect(box?.north).toBeCloseTo(48.01);
    expect(byName(await places.measureArchived(CITY, shapes, STREETS, { write: false }))).toEqual(own);
    expect((await places.list(CITY)).every(({ pathMeters }) => pathMeters === 0)).toBe(true);
    expect(byName(await places.measureArchived(CITY, shapes, STREETS, { write: true }))).toEqual(own);
    expect(byName(await places.list(CITY))).toEqual(own);

    const [left] = await testDatabase.database.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM street_segments WHERE area_id = ${CITY}`,
    );
    expect(left?.n).toBe(0);
  });
});

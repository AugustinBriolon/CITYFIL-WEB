import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { createCityImportQueueRepository } from "@/server/repositories/city-import-queue-repository";
import { createCityPlaceRepository } from "@/server/repositories/city-place-repository";
import { createCoverageRepository } from "@/server/repositories/coverage-repository";
import { createPublicCityRepository } from "@/server/repositories/public-city-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { toActivityRecord } from "@/server/strava/run-activity";

import { buildStravaActivity } from "../fixtures/strava";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const areas = createAreaRepository(database);
const importQueue = createCityImportQueueRepository(database);
const coverage = createCoverageRepository(database);
const activities = createActivityRepository(database);
const accounts = createStravaAccountRepository(database);
const publicCities = createPublicCityRepository(database);
const cityPlaces = createCityPlaceRepository(database);

/** A 0.01° square town at `west`, crossed by one street along its middle. */
function town(osmRelationId: number, west: number): AreaImport {
  const [south, east, north] = [48.0, west + 0.01, 48.01];
  return {
    osmRelationId,
    name: `Town ${osmRelationId}`,
    adminLevel: 8,
    boundaryLines: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
    streets: [
      {
        osmWayId: osmRelationId * 10,
        name: "Main Street",
        highway: "residential",
        coordinates: [
          [west + 0.001, 48.005],
          [west + 0.005, 48.005],
          [east - 0.001, 48.005],
        ],
      },
    ],
  };
}

const RUN_IN = town(1, 2.0);
const NOBODY = town(2, 2.1);
const LINKED = town(3, 2.2);
const QUEUED = town(4, 2.3);

async function runner() {
  return accounts.createWithUser(
    { displayName: "Ada", avatarUrl: null },
    { athleteId: "42", accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
  );
}

async function segmentCount(osmRelationId: number) {
  const [row] = await database.$client`SELECT count(*)::int AS n FROM street_segments WHERE area_id = ${osmRelationId}`;
  return row!.n as number;
}

describe("archiving the streets of cities nobody runs in", () => {
  beforeEach(async () => {
    await testDatabase.reset();
    for (const city of [RUN_IN, NOBODY, LINKED, QUEUED]) {
      await areas.replaceArea(city);
      await cityPlaces.replace(city.osmRelationId, []);
    }
    const ada = await runner();
    const run = toActivityRecord(
      buildStravaActivity({
        id: "7",
        map: {
          summary_polyline: polyline.encode([
            [48.005, 2.001],
            [48.005, 2.005],
            [48.005, 2.009],
          ]),
        },
      }),
      ada.id,
    );
    await activities.upsertMany([run]);
    await coverage.matchPendingActivities({ userId: ada.id });
    await database.execute(
      sql`INSERT INTO user_cities (user_id, osm_relation_id, name) VALUES (${ada.id}, ${LINKED.osmRelationId}, 'Linked')`,
    );
    await importQueue.enqueueMissing([{ osmRelationId: QUEUED.osmRelationId, name: "Queued" }]);
    // Queued only while it waits: a stored city is not queued, so the row is put in by hand.
    await database.execute(
      sql`INSERT INTO city_import_queue (osm_relation_id, name) VALUES (${QUEUED.osmRelationId}, 'Queued') ON CONFLICT DO NOTHING`,
    );
  });
  afterAll(() => testDatabase.close());

  it("lists only a city with no run, no runner linked and no import waiting", async () => {
    expect(await segmentCount(RUN_IN.osmRelationId)).toBeGreaterThan(0);
    const [matched] = await database.$client`SELECT count(*)::int AS n FROM activity_street_segments`;
    expect(matched!.n).toBeGreaterThan(0);

    expect((await areas.listArchivableCities(10)).map((city) => city.osmRelationId)).toEqual([NOBODY.osmRelationId]);
  });

  it("drops an archivable city's streets and marks it, but never a city with a runner", async () => {
    await expect(areas.archiveCityStreets(RUN_IN.osmRelationId)).resolves.toBe(false);
    await expect(areas.archiveCityStreets(LINKED.osmRelationId)).resolves.toBe(false);
    await expect(areas.archiveCityStreets(QUEUED.osmRelationId)).resolves.toBe(false);
    await expect(areas.archiveCityStreets(NOBODY.osmRelationId)).resolves.toBe(true);

    expect(await segmentCount(NOBODY.osmRelationId)).toBe(0);
    expect(await segmentCount(RUN_IN.osmRelationId)).toBeGreaterThan(0);
    expect(await segmentCount(LINKED.osmRelationId)).toBeGreaterThan(0);
    await expect(areas.archiveCityStreets(NOBODY.osmRelationId)).resolves.toBe(false);
    await expect(areas.listArchivableCities(10)).resolves.toEqual([]);
  });

  it("counts an archived city as not imported, so a runner's arrival queues it, and its import brings it back", async () => {
    await areas.archiveCityStreets(NOBODY.osmRelationId);

    await expect(areas.hasStreetsImported(NOBODY.osmRelationId)).resolves.toBe(false);
    await expect(importQueue.enqueueMissing([{ osmRelationId: NOBODY.osmRelationId, name: "Back" }])).resolves.toBe(1);

    await areas.replaceArea(NOBODY);
    await expect(areas.hasStreetsImported(NOBODY.osmRelationId)).resolves.toBe(true);
    const [row] =
      await database.$client`SELECT streets_archived_at FROM areas WHERE osm_relation_id = ${NOBODY.osmRelationId}`;
    expect(row!.streets_archived_at).toBeNull();
    expect(await segmentCount(NOBODY.osmRelationId)).toBeGreaterThan(0);
  });

  it("lists an archived city exactly as before, then with its new streets once imported again", async () => {
    const before = await publicCities.listCities();
    expect(before).toHaveLength(4);
    expect(before.every((city) => city.streetCount === 1)).toBe(true);

    await areas.archiveCityStreets(NOBODY.osmRelationId);
    expect(await publicCities.listCities()).toEqual(before);

    const [mainStreet] = NOBODY.streets;
    const newStreet = {
      osmWayId: 999,
      name: "New Street",
      highway: "residential",
      coordinates: mainStreet!.coordinates.map(([lng, lat]) => [lng!, lat! + 0.002]),
    };
    await areas.replaceArea({ ...NOBODY, streets: [mainStreet!, newStreet] });
    const slug = await publicCities.slugOf(NOBODY.osmRelationId);
    await expect(publicCities.findBySlug(slug!)).resolves.toMatchObject({ streetCount: 2 });
    const [row] =
      await database.$client`SELECT archived_street_count FROM areas WHERE osm_relation_id = ${NOBODY.osmRelationId}`;
    expect(row!.archived_street_count).toBeNull();
  });

  it("gives a city archived without its street count the one found, once, and leaves its streets archived", async () => {
    await areas.archiveCityStreets(NOBODY.osmRelationId);
    await database.execute(sql`UPDATE areas SET archived_street_count = NULL`);
    const slug = await publicCities.slugOf(NOBODY.osmRelationId);
    await expect(publicCities.findBySlug(slug!)).resolves.toMatchObject({ streetCount: 0 });

    const page = { after: 0, limit: 10 };
    await expect(areas.listArchivedWithoutStreetCount(page)).resolves.toEqual([
      { osmRelationId: NOBODY.osmRelationId, slug },
    ]);
    await expect(areas.listArchivedWithoutStreetCount({ ...page, after: NOBODY.osmRelationId })).resolves.toEqual([]);

    await expect(areas.storeArchivedStreetCount(NOBODY.osmRelationId, 42)).resolves.toBe(true);
    await expect(areas.storeArchivedStreetCount(NOBODY.osmRelationId, 7)).resolves.toBe(false);
    await expect(areas.storeArchivedStreetCount(RUN_IN.osmRelationId, 7)).resolves.toBe(false);
    await expect(areas.listArchivedWithoutStreetCount(page)).resolves.toEqual([]);
    await expect(publicCities.findBySlug(slug!)).resolves.toMatchObject({ streetCount: 42 });
    await expect(areas.hasStreetsImported(NOBODY.osmRelationId)).resolves.toBe(false);
  });

  it("never archives a city whose places were not read: they are measured on its streets (ADR 0117)", async () => {
    await database.execute(sql`UPDATE areas SET places_imported_at = NULL`);
    await expect(areas.listArchivableCities(10)).resolves.toEqual([]);
    await expect(areas.archiveCityStreets(NOBODY.osmRelationId)).resolves.toBe(false);
  });

  it("lists an archived city without places apart: there is no street left to measure them on", async () => {
    await areas.archiveCityStreets(NOBODY.osmRelationId);
    await database.execute(sql`UPDATE areas SET places_imported_at = NULL`);
    const ids = (cities: { areaId: number }[]) => cities.map(({ areaId }) => areaId);
    expect(ids(await cityPlaces.listPending(10))).not.toContain(NOBODY.osmRelationId);
    expect(ids(await cityPlaces.listArchivedPending(10))).toEqual([NOBODY.osmRelationId]);
  });
});

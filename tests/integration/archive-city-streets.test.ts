import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { createCityImportQueueRepository } from "@/server/repositories/city-import-queue-repository";
import { createCoverageRepository } from "@/server/repositories/coverage-repository";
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
    for (const city of [RUN_IN, NOBODY, LINKED, QUEUED]) await areas.replaceArea(city);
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
});

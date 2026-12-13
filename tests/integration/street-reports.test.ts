import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import {
  createCoverageRepository,
  loadPlanSegments,
  NO_COVERED_SEGMENTS,
} from "@/server/repositories/coverage-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { createStreetReportRepository } from "@/server/repositories/street-report-repository";
import { createStreetReportService } from "@/server/services/street-report-service";
import { STREET_REPORT_PENDING_LIMIT } from "@/lib/streets/street-report";
import { toActivityRecord } from "@/server/strava/run-activity";

import { buildStravaActivity } from "../fixtures/strava";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const accounts = createStravaAccountRepository(database);
const activities = createActivityRepository(database);
const areas = createAreaRepository(database);
const coverage = createCoverageRepository(database);
const reports = createStreetReportRepository(database);
const service = createStreetReportService({ reports, coverage });

const AREA = 1001;
const MAIN_WAY = 1;
const CROSS_WAY = 2;
// A 0.01° square city: Main Street runs west-east (~745 m), Cross Street south-north (~1,112 m), and a
// footpath that navigates but does not count.
const city: AreaImport = {
  osmRelationId: AREA,
  name: "Squareville",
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
    {
      osmWayId: MAIN_WAY,
      name: "Main Street",
      highway: "residential",
      coordinates: [
        [2.0, 48.005],
        [2.005, 48.005],
        [2.01, 48.005],
      ],
    },
    {
      osmWayId: CROSS_WAY,
      name: "Cross Street",
      highway: "tertiary",
      coordinates: [
        [2.005, 48.0],
        [2.005, 48.005],
        [2.005, 48.01],
      ],
    },
    {
      osmWayId: 3,
      name: null,
      highway: "footway",
      countsForCoverage: false,
      coordinates: [
        [2.001, 48.002],
        [2.003, 48.002],
      ],
    },
  ],
};
/** About 11 m north of Main Street, far from Cross Street. */
const NEAR_MAIN = { lng: 2.002, lat: 48.0051 };
const NEAR_CROSS = { lng: 2.00505, lat: 48.008 };

async function linkRunner(athleteId: number) {
  const user = await accounts.createWithUser(
    { displayName: `Runner ${athleteId}`, avatarUrl: null },
    { athleteId: String(athleteId), accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
  );
  await database.execute(
    sql`INSERT INTO user_cities (user_id, osm_relation_id, name) VALUES (${user.id}, ${AREA}, 'Squareville')`,
  );
  return user;
}

async function cityTotal() {
  const [row] = await database.execute<{ meters: number }>(
    sql`SELECT street_length_meters::float8 AS meters FROM areas WHERE osm_relation_id = ${AREA}`,
  );
  return row!.meters;
}

async function wayMeters(osmWayId: number) {
  const [row] = await database.execute<{ meters: number }>(
    sql`SELECT sum(length_meters)::float8 AS meters FROM street_segments WHERE osm_way_id = ${osmWayId}`,
  );
  return row!.meters;
}

/** OSM way ids in the planner's input for this runner (null: a newcomer). */
async function plannedWays(userId: string | null) {
  const segments = await loadPlanSegments(database, AREA, NO_COVERED_SEGMENTS, userId);
  const rows = await database.execute<{ id: number; osm_way_id: string }>(
    sql`SELECT id::int AS id, osm_way_id FROM street_segments`,
  );
  const wayOf = new Map(rows.map((row) => [row.id, Number(row.osm_way_id)]));
  return [...new Set(segments.map((segment) => wayOf.get(segment.id)!))].sort();
}

const report = (userId: string, point: { lng: number; lat: number }, comment?: string) =>
  service.report(userId, { areaId: AREA, ...point, comment });

async function reportId(userId: string, point: { lng: number; lat: number }) {
  const result = await report(userId, point);
  if (result.status !== "created") throw new Error(`Report not created: ${result.status}`);
  return result.report.id;
}

describe("street reports in PostGIS", () => {
  beforeEach(async () => {
    await testDatabase.reset();
    await areas.replaceArea(city);
  });

  afterAll(async () => {
    await testDatabase.close();
  });

  describe("resolving the tapped street", () => {
    it("finds the nearest street within 30 m, in that city only", async () => {
      expect(await reports.findNearestWay(AREA, NEAR_MAIN)).toEqual({ osmWayId: MAIN_WAY, name: "Main Street" });
      // 28 m and 34 m north of Main Street.
      expect(await reports.findNearestWay(AREA, { lng: 2.002, lat: 48.00525 })).toBeDefined();
      expect(await reports.findNearestWay(AREA, { lng: 2.002, lat: 48.00531 })).toBeUndefined();
      expect(await reports.findNearestWay(AREA + 1, NEAR_MAIN)).toBeUndefined();
    });

    it("takes the closer of two streets at a junction", async () => {
      expect((await reports.findNearestWay(AREA, { lng: 2.00502, lat: 48.0052 }))!.osmWayId).toBe(CROSS_WAY);
      expect((await reports.findNearestWay(AREA, { lng: 2.0052, lat: 48.00502 }))!.osmWayId).toBe(MAIN_WAY);
    });

    it("ignores paths that do not count for coverage", async () => {
      expect(await reports.findNearestWay(AREA, { lng: 2.002, lat: 48.002 })).toBeUndefined();
    });
  });

  it("returns the report with every piece of the street, and lists it for review", async () => {
    const ada = await linkRunner(1);

    const result = await report(ada.id, NEAR_MAIN, "Closed gate");

    if (result.status !== "created") throw new Error(result.status);
    expect(result.report).toMatchObject({ status: "pending", name: "Main Street" });
    expect(result.report.paths).toHaveLength(15);
    expect(result.report.paths[0]![0]).toEqual([2, 48.005]);
    expect(await reports.listForMap(ada.id, AREA)).toEqual([result.report]);

    const [pending] = await reports.listPending();
    expect(pending).toMatchObject({
      id: result.report.id,
      cityName: "Squareville",
      streetName: "Main Street",
      comment: "Closed gate",
      reporterId: ada.id,
      reporterName: "Runner 1",
      lat: NEAR_MAIN.lat,
      lng: NEAR_MAIN.lng,
    });
    expect(pending!.createdAt).toBeInstanceOf(Date);
  });

  it("keeps one report per runner and street, and refuses a street already approved", async () => {
    const ada = await linkRunner(1);
    const bob = await linkRunner(2);
    const id = await reportId(ada.id, NEAR_MAIN);

    expect(await report(ada.id, NEAR_MAIN)).toEqual({ status: "already_reported" });
    expect(
      await reports.create(
        {
          userId: ada.id,
          areaId: AREA,
          osmWayId: MAIN_WAY,
          streetName: null,
          ...NEAR_MAIN,
          comment: null,
        },
        STREET_REPORT_PENDING_LIMIT,
      ),
    ).toBeNull();

    await service.review(id, "approved");
    // The street no longer counts, yet tapping it still says why instead of "no street here".
    expect(await report(bob.id, NEAR_MAIN)).toEqual({ status: "already_reported" });
  });

  it("lets reports sent together past the pending limit only up to it", async () => {
    const ada = await linkRunner(1);
    const street = (osmWayId: number) => ({
      userId: ada.id,
      areaId: AREA,
      osmWayId,
      streetName: null,
      ...NEAR_MAIN,
      comment: null,
    });

    const created = await Promise.all([MAIN_WAY, CROSS_WAY, 3, 4, 5].map((way) => reports.create(street(way), 2)));

    expect(created.filter(Boolean)).toHaveLength(2);
    expect(await reports.countPending(ada.id)).toBe(2);
  });

  describe("planner input", () => {
    it("leaves a pending street out for its reporter only", async () => {
      const ada = await linkRunner(1);
      const bob = await linkRunner(2);
      expect(await plannedWays(ada.id)).toEqual([1, 2, 3]);

      await reportId(ada.id, NEAR_CROSS);

      expect(await plannedWays(ada.id)).toEqual([1, 3]);
      expect(await plannedWays(bob.id)).toEqual([1, 2, 3]);
      expect(await plannedWays(null)).toEqual([1, 2, 3]);
      // Pending changes no figure.
      expect(await cityTotal()).toBeCloseTo((await wayMeters(MAIN_WAY)) + (await wayMeters(CROSS_WAY)), 3);
    });

    it("leaves an approved street out for everyone, and brings a rejected one back", async () => {
      const ada = await linkRunner(1);
      const bob = await linkRunner(2);
      const id = await reportId(ada.id, NEAR_CROSS);

      await service.review(id, "approved");
      expect(await plannedWays(ada.id)).toEqual([1, 3]);
      expect(await plannedWays(bob.id)).toEqual([1, 3]);
      expect(await plannedWays(null)).toEqual([1, 3]);
      const plan = await coverage.getRunPlanStreets(bob.id, AREA, 5000);
      expect(plan.targetMeters).toBeLessThanOrEqual((await wayMeters(MAIN_WAY)) + 1);

      await service.review(id, "rejected");
      expect(await plannedWays(ada.id)).toEqual([1, 2, 3]);
      expect(await plannedWays(bob.id)).toEqual([1, 2, 3]);
    });
  });

  describe("city total", () => {
    it("drops the street on approval, for every runner", async () => {
      const ada = await linkRunner(1);
      const bob = await linkRunner(2);
      const main = await wayMeters(MAIN_WAY);
      const cross = await wayMeters(CROSS_WAY);
      // Bob ran all of Main Street.
      const run = toActivityRecord(
        buildStravaActivity({
          id: "500",
          map: {
            summary_polyline: polyline.encode([
              [48.005, 2.0],
              [48.005, 2.005],
              [48.005, 2.01],
            ]),
          },
        }),
        bob.id,
      );
      await activities.upsertMany([run]);
      await coverage.matchPendingActivities();
      const before = (await coverage.listCityCoverage(bob.id))[0]!;
      expect(before.totalMeters).toBeCloseTo(main + cross, 3);

      await service.review(await reportId(ada.id, NEAR_CROSS), "approved");

      expect(await cityTotal()).toBeCloseTo(main, 3);
      const after = (await coverage.listCityCoverage(bob.id))[0]!;
      expect(after.totalMeters).toBeCloseTo(main, 3);
      expect(after.strictCoveredMeters).toBeCloseTo(before.strictCoveredMeters, 3);
      // Nothing of Cross Street is left to run on the map.
      const uncovered = await coverage.getUncoveredStreets(bob.id, AREA);
      expect(JSON.stringify(uncovered)).not.toContain("48.008");
      expect((await reports.listForMap(bob.id, AREA)).map((entry) => entry.status)).toEqual(["approved"]);
    });

    it("stays without the street after the city is imported again", async () => {
      const ada = await linkRunner(1);
      await service.review(await reportId(ada.id, NEAR_CROSS), "approved");

      const imported = await areas.replaceArea(city);

      const main = await wayMeters(MAIN_WAY);
      expect(imported.streetLengthMeters).toBeCloseTo(main, 3);
      expect(await cityTotal()).toBeCloseTo(main, 3);
      expect(await plannedWays(null)).toEqual([1, 3]);
      // The report outlives the segments it was made on and still draws the street.
      const [approved] = await reports.listForMap(ada.id, AREA);
      expect(approved!.paths).toHaveLength(23);
    });

    it("stays without the street after a tiled import", async () => {
      const ada = await linkRunner(1);
      await service.review(await reportId(ada.id, NEAR_CROSS), "approved");

      await areas.startTiledImport(city);
      for (let tile = await areas.nextImportTile(AREA); tile; tile = await areas.nextImportTile(AREA)) {
        await areas.importTile(AREA, tile, city.streets);
      }
      const imported = await areas.finishTiledImport(AREA);

      expect(imported.streetLengthMeters).toBeCloseTo(await wayMeters(MAIN_WAY), 3);
    });

    it("counts the street again once the approval is withdrawn, and credits runs made meanwhile", async () => {
      const ada = await linkRunner(1);
      const bob = await linkRunner(2);
      const full = await cityTotal();
      const id = await reportId(ada.id, NEAR_CROSS);
      await service.review(id, "approved");
      // Bob runs Cross Street while it does not count: nothing is credited.
      const run = toActivityRecord(
        buildStravaActivity({
          id: "501",
          map: {
            summary_polyline: polyline.encode([
              [48.0, 2.005],
              [48.005, 2.005],
              [48.01, 2.005],
            ]),
          },
        }),
        bob.id,
      );
      await activities.upsertMany([run]);
      await coverage.matchPendingActivities();
      expect((await coverage.listCityCoverage(bob.id))[0]!.strictCoveredMeters).toBeLessThan(100);

      await service.review(id, "rejected");

      expect(await cityTotal()).toBeCloseTo(full, 3);
      const restored = (await coverage.listCityCoverage(bob.id))[0]!;
      expect(restored.totalMeters).toBeCloseTo(full, 3);
      expect(restored.strictCoveredMeters).toBeGreaterThan((await wayMeters(CROSS_WAY)) - 1);
      expect(await reports.listForMap(bob.id, AREA)).toEqual([]);
    });

    it("keeps a street two runners reported out until both approvals are gone", async () => {
      const ada = await linkRunner(1);
      const bob = await linkRunner(2);
      const full = await cityTotal();
      const first = await reportId(ada.id, NEAR_CROSS);
      const second = await reportId(bob.id, NEAR_CROSS);
      await service.review(first, "approved");
      await service.review(second, "approved");
      expect(await reports.listForMap(ada.id, AREA)).toHaveLength(1);

      await service.review(first, "rejected");
      expect(await cityTotal()).toBeLessThan(full - 1000);

      await service.review(second, "rejected");
      expect(await cityTotal()).toBeCloseTo(full, 3);
    });

    it("answers nothing for a report that does not exist", async () => {
      expect(await reports.review("00000000-0000-4000-8000-000000000000", "approved")).toBeNull();
    });
  });
});

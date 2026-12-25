import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { matchInLanes } from "@/server/coverage/match-lanes";
import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { createCoverageRepository, MATCH_ACTIVITY_BATCH_SIZE } from "@/server/repositories/coverage-repository";
import { createRunnerSignalRepository } from "@/server/repositories/runner-signal-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { toActivityRecord } from "@/server/strava/run-activity";

import { buildStravaActivity } from "../fixtures/strava";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const accounts = createStravaAccountRepository(testDatabase.database);
const activities = createActivityRepository(testDatabase.database);
const areas = createAreaRepository(testDatabase.database);
const coverage = createCoverageRepository(testDatabase.database);
const runnerSignals = createRunnerSignalRepository(testDatabase.database);

// A 0.01° square city (~745 m × 1,112 m) whose boundary is split across two ways, like OSM relations.
const MAIN_STREET_LATITUDE = 48.005;
const CROSS_STREET_LONGITUDE = 2.005;
const squareCity: AreaImport = {
  osmRelationId: 1001,
  name: "Squareville",
  adminLevel: 8,
  boundaryLines: [
    [
      [2.0, 48.0],
      [2.01, 48.0],
      [2.01, 48.01],
    ],
    [
      [2.01, 48.01],
      [2.0, 48.01],
      [2.0, 48.0],
    ],
  ],
  streets: [
    // Crosses both city limits: only the ~745 m inside counts.
    {
      osmWayId: 1,
      name: "Main Street",
      highway: "residential",
      // Crossing streets share a node in OSM: that shared vertex is what makes the junction (ADR 0021).
      coordinates: [
        [1.995, MAIN_STREET_LATITUDE],
        [CROSS_STREET_LONGITUDE, MAIN_STREET_LATITUDE],
        [2.015, MAIN_STREET_LATITUDE],
      ],
    },
    {
      osmWayId: 2,
      name: "Cross Street",
      highway: "tertiary",
      coordinates: [
        [CROSS_STREET_LONGITUDE, 47.998],
        [CROSS_STREET_LONGITUDE, MAIN_STREET_LATITUDE],
        [CROSS_STREET_LONGITUDE, 48.012],
      ],
    },
    {
      osmWayId: 3,
      name: "Elsewhere Road",
      highway: "residential",
      coordinates: [
        [2.02, 48.005],
        [2.03, 48.005],
      ],
    },
  ],
};

const MAIN_STREET_METERS = 745;
const CROSS_STREET_METERS = 1112;

function encodeRoute(latitude: number, fromLongitude: number, toLongitude: number) {
  return polyline.encode([
    [latitude, fromLongitude],
    [latitude, (fromLongitude + toLongitude) / 2],
    [latitude, toLongitude],
  ]);
}

async function recordRun(userId: string, id: number, summaryPolyline: string) {
  const record = toActivityRecord(
    buildStravaActivity({ id: String(id), map: { summary_polyline: summaryPolyline } }),
    userId,
  );
  await activities.upsertMany([record]);
  return record;
}

async function linkRunner(athleteId: number) {
  return accounts.createWithUser(
    { displayName: `Runner ${athleteId}`, avatarUrl: null },
    { athleteId: String(athleteId), accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
  );
}

async function linkCity(userId: string, osmRelationId: number, name: string) {
  await testDatabase.database.execute(
    sql`INSERT INTO user_cities (user_id, osm_relation_id, name) VALUES (${userId}, ${osmRelationId}, ${name})`,
  );
}

describe("street coverage in PostGIS", () => {
  beforeEach(async () => {
    await testDatabase.reset();
  });

  afterAll(async () => {
    await testDatabase.close();
  });

  describe("area import", () => {
    it("clips streets to the city and splits them into pieces of at most 50 m", async () => {
      const result = await areas.replaceArea(squareCity);

      expect(result.streetLengthMeters).toBeGreaterThan(MAIN_STREET_METERS + CROSS_STREET_METERS - 10);
      expect(result.streetLengthMeters).toBeLessThan(MAIN_STREET_METERS + CROSS_STREET_METERS + 10);
      expect(result.segmentCount).toBe(15 + 23);

      const [longest] = await testDatabase.database.execute<{ meters: number; ways: number[] }>(
        "SELECT max(length_meters) AS meters, array_agg(DISTINCT osm_way_id)::int[] AS ways FROM street_segments",
      );
      expect(longest!.meters).toBeLessThanOrEqual(50);
      expect(longest!.ways).toEqual([1, 2]);
    });

    it("replaces a city on re-import instead of duplicating its streets", async () => {
      await areas.replaceArea(squareCity);
      const result = await areas.replaceArea({ ...squareCity, streets: squareCity.streets.slice(0, 1) });

      expect(result.segmentCount).toBe(15);
    });

    it("filters start points that already fall inside an imported city", async () => {
      await areas.replaceArea(squareCity);

      await expect(
        areas.filterPointsOutsideAreas([
          { lat: 48.005, lon: 2.005 },
          { lat: 48.5, lon: 2.5 },
        ]),
      ).resolves.toEqual([{ lat: 48.5, lon: 2.5 }]);
    });
  });

  describe("run matching", () => {
    beforeEach(async () => {
      await areas.replaceArea(squareCity);
    });

    it("lists runs touching the city, cut at its boundary, and skips unrelated runs", async () => {
      const runner = await linkRunner(43);
      await recordRun(runner.id, 10, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await recordRun(runner.id, 11, encodeRoute(MAIN_STREET_LATITUDE, 2.005, 2.05));
      await recordRun(runner.id, 12, encodeRoute(48.5, 2.5, 2.51));
      // A figure eight crosses itself inside the city: still one stretch, not one per crossing.
      await recordRun(
        runner.id,
        13,
        polyline.encode([
          [48.002, 2.002],
          [48.008, 2.008],
          [48.008, 2.002],
          [48.002, 2.008],
        ]),
      );

      const parts = await coverage.listRunPartsInArea(runner.id, 1001);

      expect([...parts.keys()].sort()).toEqual(["10", "11", "13"]);
      expect(parts.get("13")).toHaveLength(1);
      // Run 11 heads far east of the city: only its stretch inside is kept.
      const longitudes = polyline.decode(parts.get("11")![0]!).map(([, longitude]) => longitude);
      expect(Math.max(...longitudes)).toBeCloseTo(2.01, 3);
      expect(Math.min(...longitudes)).toBeCloseTo(2.005, 3);
    });

    it("stores true city totals when a runner's batches are matched side by side", async () => {
      const runner = await linkRunner(98);
      await linkCity(runner.id, 1001, "Squareville");
      const runs = MATCH_ACTIVITY_BATCH_SIZE * 3 + 4;
      for (let id = 1; id <= runs; id++) {
        // Each run a different stretch of Main Street, so every batch changes the total.
        await recordRun(runner.id, id, encodeRoute(MAIN_STREET_LATITUDE, 2.0005, 2.0005 + (id / runs) * 0.009));
      }

      for (let round = 0; round < 5; round++) {
        await testDatabase.database.execute(sql`UPDATE activities SET coverage_matched_at = NULL`);
        expect(await matchInLanes(() => coverage.matchPendingActivities({ userId: runner.id }), 20)).toBe(runs);

        expect(await coverage.hasPendingMatch({ userId: runner.id })).toBe(false);
        expect(await coverage.findCityCoverageDrift()).toEqual([]);
      }
      const [city] = await coverage.listCityCoverage(runner.id);
      expect(city?.coveredMeters).toBeGreaterThan(MAIN_STREET_METERS * 0.8);
    });

    it("builds a continuous run plan through uncovered streets instead of a scattered highlight", async () => {
      const runner = await linkRunner(99);
      await linkCity(runner.id, 1001, "Squareville");
      // Cover the western half of Main Street so the plan must start further east.
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.004));
      await coverage.matchPendingActivities({ userId: runner.id });

      const plan = await coverage.getRunPlanStreets(runner.id, 1001, 800);

      expect(plan.streets.features).toHaveLength(1);
      expect(plan.streets.features[0]?.geometry.type).toBe("LineString");
      expect(plan.streets.features[0]?.properties).toMatchObject({ areaId: 1001, kind: "route" });
      expect(plan.targetMeters).toBeGreaterThan(200);
      expect(plan.pathMeters).toBeGreaterThanOrEqual(plan.targetMeters);
      const coordinates =
        plan.streets.features[0]?.geometry.type === "LineString" ? plan.streets.features[0].geometry.coordinates : [];
      expect(coordinates.length).toBeGreaterThan(2);
    });

    it("tells a city too long for one run without planning it, and still plans one that fits", async () => {
      const runner = await linkRunner(98);
      await linkCity(runner.id, 1001, "Squareville");
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.004));
      await coverage.matchPendingActivities({ userId: runner.id });

      expect(await coverage.getFinishMeters(runner.id, 1001)).toBeGreaterThan(0);

      // The same streets, each a thousand times longer: far more left than one run holds.
      await testDatabase.database.execute("UPDATE street_segments SET length_meters = length_meters * 1000");
      expect(await coverage.getFinishMeters(runner.id, 1001)).toBeNull();
    });

    it("measures the distance from a position to each city boundary, zero inside", async () => {
      const runner = await linkRunner(77);
      await linkCity(runner.id, 1001, "Squareville");

      const inside = await coverage.listCityDistances(runner.id, { lng: 2.005, lat: 48.005 });
      // 0.005° of longitude east of the boundary at 48° N is ~373 m.
      const nearby = await coverage.listCityDistances(runner.id, { lng: 2.015, lat: 48.005 });
      const far = await coverage.listCityDistances(runner.id, { lng: 2.05, lat: 48.005 });

      expect(inside.get(1001)).toBe(0);
      expect(nearby.get(1001)).toBeGreaterThan(330);
      expect(nearby.get(1001)).toBeLessThan(420);
      expect(far.get(1001)).toBeGreaterThan(2_900);
    });

    it("anchors a run plan near the athlete on the street network", async () => {
      const runner = await linkRunner(78);
      await linkCity(runner.id, 1001, "Squareville");
      const athlete = { lng: 2.0005, lat: MAIN_STREET_LATITUDE };

      const plan = await coverage.getRunPlanStreets(runner.id, 1001, 800, { start: athlete });

      expect(plan.streets.features).toHaveLength(1);
      const geometry = plan.streets.features[0]?.geometry;
      expect(geometry?.type).toBe("LineString");
      const coordinates = geometry?.type === "LineString" ? geometry.coordinates : [];
      // The way from the athlete onto the network is counted, but the line drawn stays on the street.
      expect(coordinates).not.toContainEqual([athlete.lng, athlete.lat]);
      expect(plan.startsFromPosition).toBe(true);
      expect(plan.jumpCount).toBe(1);
      expect(plan.jumpMeters).toBeGreaterThan(0);
      expect(plan.pathMeters).toBeGreaterThan(200);
      expect(plan.targetMeters).toBeGreaterThan(200);
    });

    it("covers the pieces a run follows, but not the street it only crosses", async () => {
      const runner = await linkRunner(42);
      await linkCity(runner.id, 1001, "Squareville");
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));

      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(1);

      const [city] = await coverage.listCityCoverage(runner.id);
      expect(city).toMatchObject({ areaId: 1001, name: "Squareville", status: "ready" });
      expect(city!.bounds).toEqual([
        [2, 48],
        [2.01, 48.01],
      ]);
      // ~595 m of running plus the 20 m corridor at each end covers 13 of the 15 Main Street pieces.
      expect(city!.coveredMeters).toBeGreaterThan(600);
      expect(city!.coveredMeters).toBeLessThan(MAIN_STREET_METERS - 50);
      // Hard set (≥85%) stays Main Street only — soft rows may also record a crossed segment.
      const hardCoveredWays = await testDatabase.database.execute<{ osm_way_id: number; pieces: number }>(
        `SELECT osm_way_id::int, count(*)::int AS pieces FROM street_segments
         JOIN activity_street_segments ON segment_id = id
         WHERE covered_share >= 0.85
         GROUP BY osm_way_id`,
      );
      expect([...hardCoveredWays]).toEqual([{ osm_way_id: 1, pieces: 13 }]);
      expect(city!.strictCoveredMeters).toBeGreaterThan(600);

      const streets = await coverage.getCoveredStreets(runner.id);
      expect(streets.features).toHaveLength(1);
      expect(streets.features[0]).toMatchObject({ properties: { areaId: 1001 }, geometry: { type: "LineString" } });
      expect((await coverage.getCoveredStreets(runner.id, 1001)).features).toHaveLength(1);
      expect((await coverage.getCoveredStreets(runner.id, 9999)).features).toHaveLength(0);
    });

    it("credits the streets only the full trace reaches, where the summary hides the runner's home", async () => {
      const runner = await linkRunner(42);
      await linkCity(runner.id, 1001, "Squareville");
      // The summary starts 300 m into Main Street; the full trace, from the activity's details, runs all of it.
      const run = await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.005, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });
      const [hidden] = await coverage.listCityCoverage(runner.id);

      await activities.setFullTrace(run.stravaActivityId, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(1);

      const [whole] = await coverage.listCityCoverage(runner.id);
      expect(whole!.strictCoveredMeters).toBeGreaterThan(hidden!.strictCoveredMeters + 250);
      // Nothing the summary earned is taken back by a full trace that strays from it.
      await activities.setFullTrace(run.stravaActivityId, encodeRoute(MAIN_STREET_LATITUDE + 0.01, 2.001, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });
      expect((await coverage.listCityCoverage(runner.id))[0]!.strictCoveredMeters).toBe(hidden!.strictCoveredMeters);
      await activities.setFullTrace(run.stravaActivityId, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });
      // A later page of the activity list brings the summary alone: the full trace and its streets stay.
      await activities.upsertMany([run]);
      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(0);
      // Only runs whose runner can still be asked wait for a full trace.
      await recordRun(runner.id, 2, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      expect(await activities.listWithoutFullTrace(10)).toEqual([{ id: "2", userId: runner.id }]);
      await accounts.markActivityAccessDenied("42", new Date());
      expect(await activities.listWithoutFullTrace(10)).toEqual([]);
    });

    it("ignores a parallel street 60 m away", async () => {
      const runner = await linkRunner(42);
      await linkCity(runner.id, 1001, "Squareville");
      // Stay west of Cross Street (lon 2.005) so soft credit cannot come from a perpendicular crossing.
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE + 0.00054, 2.001, 2.003));

      await coverage.matchPendingActivities({ userId: runner.id });

      const [city] = await coverage.listCityCoverage(runner.id);
      expect(city).toMatchObject({ status: "ready", coveredMeters: 0 });
    });

    it("only matches the requested runner and counts each run once", async () => {
      const runner = await linkRunner(42);
      const other = await linkRunner(7);
      await linkCity(runner.id, 1001, "Squareville");
      await linkCity(other.id, 1001, "Squareville");
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await recordRun(other.id, 2, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));

      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(1);
      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(0);
      expect(await coverage.hasPendingMatch({ userId: runner.id })).toBe(false);
      expect(await coverage.hasPendingMatch({ userId: other.id })).toBe(true);
      expect((await coverage.listCityCoverage(other.id))[0]?.coveredMeters ?? 0).toBe(0);
      expect((await coverage.listCityCoverage(other.id))[0]?.status).toBe("ready");

      expect(await coverage.matchPendingActivities()).toBe(1);
      expect((await coverage.listCityCoverage(other.id))[0]?.coveredMeters).toBeGreaterThan(0);
      expect((await coverage.listCityCoverage(other.id))[0]?.status).toBe("ready");
    });

    it("matches pending runs in batches so a rematch can finish across hops", async () => {
      const { MATCH_ACTIVITY_BATCH_SIZE } = await import("@/server/repositories/coverage-repository");
      const runner = await linkRunner(55);
      await linkCity(runner.id, 1001, "Squareville");
      const runCount = MATCH_ACTIVITY_BATCH_SIZE + 3;
      for (let id = 1; id <= runCount; id++) {
        await recordRun(runner.id, id, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      }

      expect(await coverage.hasPendingMatch({ userId: runner.id })).toBe(true);
      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(MATCH_ACTIVITY_BATCH_SIZE);
      expect(await coverage.hasPendingMatch({ userId: runner.id })).toBe(true);
      // City stays ready so % is not blanked while other runs rematch in the background.
      expect((await coverage.listCityCoverage(runner.id))[0]?.status).toBe("ready");

      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(3);
      expect(await coverage.hasPendingMatch({ userId: runner.id })).toBe(false);
      expect((await coverage.listCityCoverage(runner.id))[0]?.status).toBe("ready");
    });

    it("re-matches a run whose trace changed, and keeps matches for unchanged ones", async () => {
      const runner = await linkRunner(42);
      await linkCity(runner.id, 1001, "Squareville");
      const run = await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });

      await activities.upsertMany([{ ...run, name: "Renamed" }]);
      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(0);

      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.004));
      expect(await coverage.matchPendingActivities({ userId: runner.id })).toBe(1);
      const [city] = await coverage.listCityCoverage(runner.id);
      expect(city!.coveredMeters).toBeLessThan(400);
    });

    it("drops coverage with the run once recounted, and re-matches everything on demand", async () => {
      const runner = await linkRunner(42);
      await linkCity(runner.id, 1001, "Squareville");
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await coverage.matchPendingActivities();

      await testDatabase.database.execute(sql`UPDATE activities SET coverage_matched_at = NULL`);
      expect(await coverage.matchPendingActivities()).toBe(1);

      await activities.deleteForUser(runner.id, "1");
      await coverage.refreshCityCoverage({ userId: runner.id });
      expect((await coverage.listCityCoverage(runner.id))[0]?.coveredMeters ?? 0).toBe(0);
    });

    it("lists a discovered city as pending until shared streets exist", async () => {
      const runner = await linkRunner(42);
      await linkCity(runner.id, 9999, "Pendingville");

      await expect(coverage.listCityCoverage(runner.id)).resolves.toEqual([
        {
          areaId: 9999,
          name: "Pendingville",
          status: "pending",
          coveredMeters: 0,
          strictCoveredMeters: 0,
          totalMeters: 0,
          bounds: null,
          importProgress: null,
        },
      ]);
    });
  });

  describe("stored city coverage (ADR 0059)", () => {
    const storedMeters = async (userId: string) => {
      const rows = await testDatabase.database.execute<{ area_id: string; covered_meters: number }>(
        sql`SELECT area_id, covered_meters FROM runner_city_coverage WHERE user_id = ${userId}`,
      );
      return new Map(rows.map((row) => [Number(row.area_id), row.covered_meters]));
    };

    beforeEach(async () => {
      await areas.replaceArea(squareCity);
    });

    it("is written by matching, for the runner matched only", async () => {
      const runner = await linkRunner(201);
      const other = await linkRunner(202);
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));

      await coverage.matchPendingActivities({ userId: runner.id });

      expect((await storedMeters(runner.id)).get(1001)).toBeGreaterThan(400);
      expect(await storedMeters(other.id)).toEqual(new Map());
      expect(await coverage.findCityCoverageDrift()).toEqual([]);
    });

    it("grows with each run and never drifts from the matches", async () => {
      const runner = await linkRunner(203);
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.004));
      await coverage.matchPendingActivities({ userId: runner.id });
      const first = (await storedMeters(runner.id)).get(1001)!;

      await recordRun(runner.id, 2, encodeRoute(MAIN_STREET_LATITUDE, 2.004, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });

      expect((await storedMeters(runner.id)).get(1001)).toBeGreaterThan(first);
      expect(await coverage.findCityCoverageDrift()).toEqual([]);
    });

    it("loses the streets of a deleted run once refreshed, and reports the drift until then", async () => {
      const runner = await linkRunner(204);
      const run = await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });

      await activities.deleteForUser(runner.id, run.stravaActivityId);
      expect(await coverage.findCityCoverageDrift()).toHaveLength(1);

      await coverage.refreshCityCoverage({ userId: runner.id });
      expect(await storedMeters(runner.id)).toEqual(new Map());
      expect(await coverage.findCityCoverageDrift()).toEqual([]);
    });

    it("follows a city whose streets are imported again", async () => {
      const runner = await linkRunner(205);
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });

      // Main Street is gone from the new import: nothing of this run is left to credit.
      await coverage.markActivitiesPendingForArea(1001);
      await areas.replaceArea({ ...squareCity, streets: squareCity.streets.slice(1) });
      await coverage.matchPendingActivities();

      expect(await coverage.findCityCoverageDrift()).toEqual([]);
      expect((await storedMeters(runner.id)).get(1001) ?? 0).toBeLessThan(60);
    });

    it("rebuilds everyone's rows from nothing", async () => {
      const runner = await linkRunner(206);
      await recordRun(runner.id, 1, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));
      await coverage.matchPendingActivities({ userId: runner.id });
      const before = (await storedMeters(runner.id)).get(1001)!;
      await testDatabase.database.execute(sql`DELETE FROM runner_city_coverage`);

      await coverage.refreshCityCoverage();

      // To the millimetre: the sum of the same lengths can differ in its last digit from one run to the next.
      expect((await storedMeters(runner.id)).get(1001)).toBeCloseTo(before, 3);
    });
  });

  describe("plausible runs only (ADR 0048)", () => {
    const alongMainStreet = encodeRoute(MAIN_STREET_LATITUDE, 2.0005, 2.0095);

    async function recordWith(userId: string, id: number, figures: { distance: number; moving_time: number }) {
      const activity = buildStravaActivity({ id: String(id), map: { summary_polyline: alongMainStreet }, ...figures });
      await activities.upsertMany([toActivityRecord(activity, userId)]);
      await coverage.matchPendingActivities({ userId });
      const [city] = await coverage.listCityCoverage(userId);
      return city!.coveredMeters;
    }

    beforeEach(async () => {
      await areas.replaceArea(squareCity);
    });

    it("credits a run at a human pace, the fastest real one on record included", async () => {
      const user = await linkRunner(1);
      await linkCity(user.id, squareCity.osmRelationId, squareCity.name);

      // 5.29 m/s over 10 km is the fastest activity among 1,495 real ones (2026-12-10).
      expect(await recordWith(user.id, 1, { distance: 10_000, moving_time: 1_890 })).toBeGreaterThan(600);
    });

    it.each([
      ["faster than 7 m/s", { distance: 10_000, moving_time: 1_000 }],
      ["longer than 200 km", { distance: 250_000, moving_time: 90_000 }],
      ["without a moving time", { distance: 5_000, moving_time: 0 }],
    ])("credits nothing for an activity %s, and does not leave it pending", async (_label, figures) => {
      const user = await linkRunner(2);
      await linkCity(user.id, squareCity.osmRelationId, squareCity.name);

      expect(await recordWith(user.id, 2, figures)).toBe(0);
      expect(await coverage.hasPendingMatch({ userId: user.id })).toBe(false);
    });

    it("credits the run again once its figures are corrected on Strava", async () => {
      const user = await linkRunner(3);
      await linkCity(user.id, squareCity.osmRelationId, squareCity.name);
      expect(await recordWith(user.id, 3, { distance: 10_000, moving_time: 1_000 })).toBe(0);

      expect(await recordWith(user.id, 3, { distance: 10_000, moving_time: 3_000 })).toBeGreaterThan(600);
    });
  });

  describe("cheat signals (ADR 0051)", () => {
    const POINTS = 25;
    /** Main Street end to end; `driftDegrees` moves every other point off the centre line, like a watch does. */
    function mainStreetTrace(driftDegrees: number) {
      return polyline.encode(
        Array.from({ length: POINTS }, (_, index) => [
          MAIN_STREET_LATITUDE + (index % 2 === 0 ? driftDegrees : -driftDegrees),
          2.0005 + (index * 0.009) / (POINTS - 1),
        ]),
      );
    }

    async function streetOffset(activityId: number) {
      const [row] = await testDatabase.database.execute<{ meters: number | null }>(
        sql`SELECT street_offset_meters AS meters FROM activities WHERE strava_activity_id = ${activityId}`,
      );
      return row!.meters;
    }

    beforeEach(async () => {
      await areas.replaceArea(squareCity);
    });

    it("measures a drawn trace on the centre line and a recorded one a few metres off", async () => {
      const runner = await linkRunner(1);
      await recordRun(runner.id, 1, mainStreetTrace(0));
      // 0.00004 degrees of latitude is about 4.5 m: what a watch drifts.
      await recordRun(runner.id, 2, mainStreetTrace(0.00004));
      await recordRun(runner.id, 3, encodeRoute(MAIN_STREET_LATITUDE, 2.001, 2.009));

      await coverage.matchPendingActivities({ userId: runner.id });
      // Matching leaves it for after: the runner does not wait on it.
      expect(await streetOffset(1)).toBeNull();
      expect(await coverage.measurePendingStreetOffsets({ userId: "00000000-0000-0000-0000-000000000000" })).toBe(0);
      expect(await coverage.measurePendingStreetOffsets({ userId: runner.id })).toBe(3);
      expect(await coverage.measurePendingStreetOffsets()).toBe(0);

      expect(await streetOffset(1)).toBeLessThan(1);
      expect(await streetOffset(2)).toBeGreaterThan(3);
      expect(await streetOffset(2)).toBeLessThan(6);
      // Three points say nothing about how a trace was made.
      expect(await streetOffset(3)).toBeNull();
    });

    it("measures again the runs matched before the measure existed, one batch at a time", async () => {
      const runner = await linkRunner(1);
      await recordRun(runner.id, 1, mainStreetTrace(0));
      await recordRun(runner.id, 2, mainStreetTrace(0.00004));
      await coverage.matchPendingActivities({ userId: runner.id });
      await coverage.measurePendingStreetOffsets();
      await testDatabase.database.execute(sql`UPDATE activities SET street_offset_meters = NULL`);

      expect(await coverage.backfillStreetOffsets("0", 1)).toBe("1");
      expect(await coverage.backfillStreetOffsets("1", 1)).toBe("2");
      expect(await coverage.backfillStreetOffsets("2", 1)).toBeNull();

      expect(await streetOffset(1)).toBeLessThan(1);
      expect(await streetOffset(2)).toBeGreaterThan(3);
    });

    it("counts drawn traces and impossible trips per runner, and nothing for a runner who ran", async () => {
      const cheat = await linkRunner(1);
      const honest = await linkRunner(2);
      const record = async (userId: string, id: number, trace: string, startDate: string) => {
        const activity = buildStravaActivity({
          id: String(id),
          map: { summary_polyline: trace },
          start_date: startDate,
        });
        await activities.upsertMany([toActivityRecord(activity, userId)]);
      };
      await record(cheat.id, 1, mainStreetTrace(0), "2026-12-01T08:00:00Z");
      // Two hours later and 3,000 km away: no plane does that.
      await record(cheat.id, 2, encodeRoute(20, 30, 30.01), "2026-12-01T10:00:00Z");
      await record(honest.id, 3, mainStreetTrace(0.00004), "2026-12-01T08:00:00Z");
      // The next day in a town 80 km away: a train ride.
      await record(honest.id, 4, encodeRoute(48.005, 3.1, 3.11), "2026-12-02T08:00:00Z");
      while ((await coverage.matchPendingActivities()) > 0);
      while ((await coverage.measurePendingStreetOffsets()) > 0);

      const signals = new Map((await runnerSignals.list()).map((counts) => [counts.userId, counts]));

      expect(signals.get(cheat.id)).toMatchObject({ tightTraceRuns: 1, teleports: 1 });
      expect(signals.get(honest.id)).toMatchObject({ tightTraceRuns: 0, teleports: 0 });
      // Main Street is 745 m: both covered it for the first time that week.
      expect(signals.get(honest.id)!.maxWeeklyNewKm).toBeCloseTo(MAIN_STREET_METERS / 1000, 1);
    });
  });
});

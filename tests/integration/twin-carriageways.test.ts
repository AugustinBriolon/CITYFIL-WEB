import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { createCoverageRepository } from "@/server/repositories/coverage-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { toActivityRecord } from "@/server/strava/run-activity";

import { buildStravaActivity } from "../fixtures/strava";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const accounts = createStravaAccountRepository(testDatabase.database);
const activities = createActivityRepository(testDatabase.database);
const areas = createAreaRepository(testDatabase.database);
const coverage = createCoverageRepository(testDatabase.database);

const RUN_LATITUDE = 48.005;
/** 23 m: past the 20 m matching corridor, within the 25 m that makes two lines one street. */
const CARRIAGEWAY_GAP_DEGREES = 0.00021;
const CARRIAGEWAY_METERS = 596;
const street = (osmWayId: number, name: string, latitude: number) => ({
  osmWayId,
  name,
  highway: "residential",
  coordinates: [
    [2.001, latitude],
    [2.009, latitude],
  ],
});
const boulevardCity: AreaImport = {
  osmRelationId: 1002,
  name: "Boulevardville",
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
    street(1, "Twin Boulevard", RUN_LATITUDE),
    street(2, "Twin Boulevard", RUN_LATITUDE + CARRIAGEWAY_GAP_DEGREES),
    // As close on the other side, but another street: it has to be run.
    street(3, "Side Street", RUN_LATITUDE - CARRIAGEWAY_GAP_DEGREES),
  ],
};

async function runTheSouthCarriageway(athleteId: number) {
  const runner = await accounts.createWithUser(
    { displayName: `Runner ${athleteId}`, avatarUrl: null },
    { athleteId: String(athleteId), accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
  );
  await testDatabase.database.execute(
    sql`INSERT INTO user_cities (user_id, osm_relation_id, name) VALUES (${runner.id}, 1002, 'Boulevardville')`,
  );
  const trace = polyline.encode([
    [RUN_LATITUDE, 2.0005],
    [RUN_LATITUDE, 2.005],
    [RUN_LATITUDE, 2.0095],
  ]);
  await activities.upsertMany([
    toActivityRecord(buildStravaActivity({ id: String(athleteId), map: { summary_polyline: trace } }), runner.id),
  ]);
  await coverage.matchPendingActivities({ userId: runner.id });
  return runner;
}

describe("twin carriageways", () => {
  beforeEach(async () => {
    await testDatabase.reset();
    await areas.replaceArea(boulevardCity);
  });

  afterAll(async () => {
    await testDatabase.close();
  });

  it("pairs the carriageways of one street on import, and nothing else", async () => {
    const pairs = await testDatabase.database.execute<{ ways: string; pairs: number }>(sql`
      SELECT segment.osm_way_id || '-' || twin.osm_way_id AS ways, count(*)::int AS pairs
      FROM street_segment_twins
      JOIN street_segments AS segment ON segment.id = segment_id
      JOIN street_segments AS twin ON twin.id = twin_id
      GROUP BY 1 ORDER BY 1
    `);
    // 12 pieces of 50 m per carriageway, each facing exactly one piece of the other.
    expect([...pairs]).toEqual([
      { ways: "1-2", pairs: 12 },
      { ways: "2-1", pairs: 12 },
    ]);
    expect(await areas.rebuildTwins(1002)).toBe(24);
  });

  it("credits both carriageways to a runner who ran one", async () => {
    const runner = await runTheSouthCarriageway(7);

    const matchedWays = await testDatabase.database.execute<{ osm_way_id: number }>(sql`
      SELECT DISTINCT osm_way_id::int FROM activity_street_segments JOIN street_segments ON id = segment_id
    `);
    expect([...matchedWays]).toEqual([{ osm_way_id: 1 }]);

    const [city] = await coverage.listCityCoverage(runner.id);
    expect(city!.strictCoveredMeters).toBeGreaterThan(2 * CARRIAGEWAY_METERS - 10);
    expect(city!.strictCoveredMeters).toBeLessThan(2 * CARRIAGEWAY_METERS + 10);
    expect(city!.coveredMeters).toBeCloseTo(city!.strictCoveredMeters, 0);

    const [ranked] = await coverage.listCityRankings([1002]);
    expect(ranked).toMatchObject({ userId: runner.id });
    expect(ranked!.coveredMeters).toBeCloseTo(city!.strictCoveredMeters, 0);

    // The light lookups the rankings use instead of the runner's full coverage.
    expect(await coverage.findCityOnProfile(runner.id, 1002)).toEqual({
      name: city!.name,
      totalMeters: city!.totalMeters,
    });
    expect(await coverage.findCityOnProfile(runner.id, 999)).toBeNull();
    expect(await coverage.listProfileCities(runner.id)).toEqual([{ areaId: 1002, totalMeters: city!.totalMeters }]);
    const season = await coverage.listSeasonCoveredMeters([1002], new Date("2000-01-01"), new Date("2100-01-01"));
    expect(season).toEqual([{ areaId: 1002, userId: runner.id, meters: expect.closeTo(city!.strictCoveredMeters, 0) }]);
  });

  it("counts each street once a month, twins included, and starts again the next month", async () => {
    const runner = await runTheSouthCarriageway(9); // the fixture run starts on 2026-09-01
    const [city] = await coverage.listCityCoverage(runner.id);
    const [september, october, november] = ["2026-09-01", "2026-10-01", "2026-11-01"].map((day) => new Date(day));

    const first = await coverage.sumSeasonMeters(runner.id, september!, october!);
    expect(first.meters).toBeCloseTo(city!.strictCoveredMeters, 0);
    expect(first.newMeters).toBe(first.meters);
    // Freezing a month asks for every runner at once: the same figure, and nobody listed for an empty month.
    // Close, not equal: the two queries add the same lengths in an order Postgres is free to choose.
    expect(await coverage.listSeasonMeters(september!, october!)).toEqual([
      { userId: runner.id, meters: expect.closeTo(first.meters, 6) },
    ]);
    expect(await coverage.listSeasonMeters(october!, november!)).toEqual([]);
    expect(await coverage.sumSeasonMeters(runner.id, october!, november!)).toEqual({ meters: 0, newMeters: 0 });

    const trace = polyline.encode([
      [RUN_LATITUDE, 2.0005],
      [RUN_LATITUDE, 2.0095],
    ]);
    // The same loop twice in October: once on the board, and nothing new in it.
    for (const day of ["05", "12"]) {
      const rerun = buildStravaActivity({
        id: `90${day}`,
        start_date: `2026-10-${day}T06:30:00Z`,
        map: { summary_polyline: trace },
      });
      await activities.upsertMany([toActivityRecord(rerun, runner.id)]);
    }
    await coverage.matchPendingActivities({ userId: runner.id });
    const again = await coverage.sumSeasonMeters(runner.id, october!, november!);
    expect(again.meters).toBeCloseTo(first.meters, 0);
    expect(again.newMeters).toBe(0);
    expect((await coverage.listSeasonCoveredMeters([1002], october!, november!))[0]!.meters).toBeCloseTo(
      first.meters,
      0,
    );
  });

  it("leaves only the other street to plan", async () => {
    const runner = await runTheSouthCarriageway(8);
    const plan = await coverage.getRunPlanStreets(runner.id, 1002, 3_000);
    expect(plan.targetMeters).toBeGreaterThan(CARRIAGEWAY_METERS - 10);
    expect(plan.targetMeters).toBeLessThan(CARRIAGEWAY_METERS + 10);
    expect(await coverage.getFinishMeters(runner.id, 1002)).not.toBeNull();
  });
});

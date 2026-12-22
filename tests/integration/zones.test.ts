import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAppleAccountRepository } from "@/server/repositories/apple-account-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { createConquestRepository } from "@/server/repositories/conquest-repository";
import { createCoverageRepository } from "@/server/repositories/coverage-repository";
import { createRunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { createUserCityRepository } from "@/server/repositories/user-city-repository";
import { createUserRepository } from "@/server/repositories/user-repository";
import { createZoneRepository } from "@/server/repositories/zone-repository";
import { createZoneService } from "@/server/services/zone-service";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const { database } = testDatabase;
const activities = createActivityRepository(database);
const areas = createAreaRepository(database);
const coverage = createCoverageRepository(database);
const runnerStats = createRunnerStatsRepository(database);
const userCities = createUserCityRepository(database);
const users = createUserRepository(database);
const zones = createZoneRepository(database);
const stravaAccounts = createStravaAccountRepository(database);
const tokens = { accessTokenEncrypted: "access", refreshTokenEncrypted: "refresh", tokenExpiresAt: new Date(0) };
const NOW = new Date("2026-12-22T10:00:00Z");
const service = createZoneService({
  zones,
  users,
  conquests: createConquestRepository(database),
  runnerStats,
  now: () => NOW,
});

const SOUTH = 48;
const WEST = 2;
const ROW_DEGREES = 0.002;
const LAST_COLUMN = 0.05;

/** `rows` parallel streets of about 3.7 km, 220 m apart, in a rectangle that hugs them. */
function city(osmRelationId: number, rows: number, south = SOUTH): AreaImport {
  const north = south + rows * ROW_DEGREES;
  const latitudeOf = (row: number) => south + (row + 0.5) * ROW_DEGREES;
  return {
    osmRelationId,
    name: `City ${osmRelationId}`,
    adminLevel: 8,
    boundaryLines: [
      [
        [WEST, south],
        [WEST + LAST_COLUMN, south],
        [WEST + LAST_COLUMN, north],
        [WEST, north],
        [WEST, south],
      ],
    ],
    streets: Array.from({ length: rows }, (_, row) => ({
      osmWayId: osmRelationId * 100 + row,
      name: `Street ${row}`,
      highway: "residential",
      coordinates: [
        [WEST, latitudeOf(row)],
        [WEST + LAST_COLUMN, latitudeOf(row)],
      ] as [number, number][],
    })),
  };
}

let runNumber = 0;
/** A run along whole streets of the city, from `from` to `to` of their width. */
async function runStreets(
  userId: string,
  rows: number[],
  { source = "cityfil", from = 0, to = 1, at = NOW }: { source?: string; from?: number; to?: number; at?: Date } = {},
) {
  runNumber += 1;
  for (const row of rows) {
    const latitude = SOUTH + (row + 0.5) * ROW_DEGREES;
    const trace = polyline.encode([
      [latitude, WEST + from * LAST_COLUMN],
      [latitude, WEST + to * LAST_COLUMN],
    ]);
    const run = {
      userId,
      name: "Run",
      sportType: "Run",
      startDate: new Date(at.getTime() - row * 3_600_000),
      distanceMeters: 3_700,
      movingTimeSeconds: 1_300,
      elevationGainMeters: 0,
      summaryPolyline: trace,
      fullPolyline: trace,
    };
    if (source === "strava") {
      await stravaAccounts.createForUser(userId, { athleteId: `${runNumber}`, ...tokens });
      await activities.upsertMany([{ ...run, stravaActivityId: `${runNumber}0${row}` }]);
    } else await activities.insertRecorded({ ...run, externalId: `planet-run-${runNumber}-${row}-00000000` });
  }
  await coverage.matchPendingActivities({ userId });
}

const apple = createAppleAccountRepository(database);
async function runner(name: string) {
  const userId = await apple.createWithUser(
    { displayName: name, avatarUrl: null },
    { subject: name, refreshTokenEncrypted: null },
  );
  await runnerStats.upsertStats({
    userId,
    uniqueMeters: 0,
    communesExplored: 0,
    citiesCompleted: 0,
    seasonId: "2026-12",
    seasonMeters: 0,
  });
  return userId;
}

const allRows = Array.from({ length: 8 }, (_, row) => row);

describe("neighbourhoods", () => {
  beforeEach(testDatabase.reset);
  afterAll(testDatabase.close);

  it("cover every street of a city once, tile its outline, and stay when its streets are imported again", async () => {
    // 8 streets of 3.7 km: about 30 km, so three neighbourhoods. No district known: named by where they lie.
    await areas.replaceArea(city(1, 8));
    const ada = await runner("Ada");

    const { zones: first } = await service.getCityZones(ada, 1);
    expect(first).toHaveLength(3);
    expect(new Set(first.map((zone) => zone.name)).size).toBe(3);
    expect(first.map((zone) => zone.name)).toContain("City 1 Centre");
    const total = first.reduce((sum, zone) => sum + zone.totalMeters, 0);
    // Every street, 8 of about 3,725 m each.
    expect(total).toBeGreaterThan(29_600);
    expect(total).toBeLessThan(30_000);
    expect(first.every((zone) => zone.outline && zone.totalMeters > 5_000)).toBe(true);
    expect(await zones.listBorders(first.map((zone) => zone.id))).not.toHaveLength(0);

    await areas.replaceArea(city(1, 8));
    const { zones: again } = await service.getCityZones(ada, 1);
    expect(again.map(({ id, name }) => [id, name])).toEqual(first.map(({ id, name }) => [id, name]));
    expect(again.reduce((sum, zone) => sum + zone.totalMeters, 0)).toBeCloseTo(total, 0);
  });

  it("make one of a small city, named after it", async () => {
    await areas.replaceArea(city(2, 3));

    const { zones: only } = await service.getCityZones(await runner("Ada"), 2);
    expect(only.map((zone) => zone.name)).toEqual(["City 2"]);
  });

  it("are conquered once, told once, and join into a territory", async () => {
    await areas.replaceArea(city(1, 8));
    const ada = await runner("Ada");
    await runStreets(ada, allRows);

    const { newZones } = await service.refreshForUser(ada);
    expect(newZones).toHaveLength(3);
    expect((await service.refreshForUser(ada)).newZones).toEqual([]);

    const { zones: mine, territory } = await service.getCityZones(ada, 1);
    expect(mine.every((zone) => zone.conqueredAt?.startsWith("2026-12-22") && zone.remainingMeters === 0)).toBe(true);
    expect(territory.zones).toBe(3);
    expect(territory.meters).toBeCloseTo(
      mine.reduce((sum, zone) => sum + zone.totalMeters, 0),
      0,
    );
    expect((await service.getHome(ada)).latestZone).toMatchObject({ cityName: "City 1" });
  });

  it("follow the districts people know when the commune has some", async () => {
    await areas.replaceArea({ ...city(1, 8), inseeCode: "92035" });
    const band = (code: string, name: string, from: number, to: number) =>
      sql`(${code}, '92035', ${name}, ST_Multi(ST_MakeEnvelope(${WEST}, ${SOUTH + from * ROW_DEGREES}, ${WEST + LAST_COLUMN}, ${SOUTH + to * ROW_DEGREES}, 4326)))`;
    await database.execute(sql`
      INSERT INTO districts (code, insee_code, name, boundary)
      VALUES ${band("1", "Vallées 1", 0, 2)}, ${band("2", "Vallées 2", 2, 4)}, ${band("3", "Plaisance", 4, 8)}
    `);

    const { zones: known } = await service.getCityZones(await runner("Ada"), 1);

    expect(known.map((zone) => zone.name)).toEqual(["Plaisance", "Vallées"]);
    expect(known.map((zone) => Math.round(zone.totalMeters / 1_000))).toEqual([15, 15]);
  });

  it("are cut ahead for runners' cities, then read all at once, the same as city by city", async () => {
    await areas.replaceArea(city(1, 8));
    await areas.replaceArea(city(2, 3, SOUTH + 1));
    // Nobody runs here: not cut for nothing.
    await areas.replaceArea(city(3, 3, SOUTH + 2));
    const ada = await runner("Ada");
    await userCities.upsertMany(ada, [
      { osmRelationId: 1, name: "City 1" },
      { osmRelationId: 2, name: "City 2" },
    ]);
    await runStreets(ada, allRows);
    expect(await service.getRunnerZones(ada)).toEqual({ cities: [], territory: { zones: 0, meters: 0 } });

    const bob = await runner("Bob");
    expect(await service.cutCitiesAhead(10, () => false, bob)).toBe(0);
    expect(await service.cutCitiesAhead(10, () => false)).toBe(2);
    expect(await service.cutCitiesAhead(10, () => false)).toBe(0);

    const { cities, territory } = await service.getRunnerZones(ada);
    expect(cities.map((entry) => entry.areaId).sort()).toEqual([1, 2]);
    // To the centimetre: sums of the same lengths in another order differ past the twelfth decimal.
    const rounded = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (_, item) => (typeof item === "number" ? Math.round(item * 1e5) / 1e5 : item)));
    for (const entry of cities) {
      expect(rounded(await service.getCityZones(ada, entry.areaId))).toEqual(
        rounded({ zones: entry.zones, territory }),
      );
    }
    expect(territory.zones).toBe(3);
  });

  it("are cut again once dropped, every street in its new place", async () => {
    await areas.replaceArea(city(1, 8));
    const ada = await runner("Ada");
    const { zones: first } = await service.getCityZones(ada, 1);
    await database.execute(sql`DELETE FROM city_zones`);

    const { zones: again } = await service.getCityZones(ada, 1);
    expect(again).toHaveLength(3);
    expect(again.some((zone) => first.some((old) => old.id === zone.id))).toBe(false);
    const meters = (list: typeof first) => list.reduce((sum, zone) => sum + zone.totalMeters, 0);
    expect(meters(again)).toBeCloseTo(meters(first), 0);
  });

  it("count as conquered when a city is opened long after the runs, without a word", async () => {
    await areas.replaceArea(city(1, 8));
    const ada = await runner("Ada");
    const lastYear = new Date("2025-12-22T10:00:00Z");
    await runStreets(ada, allRows, { at: lastYear });

    const { zones: mine } = await service.getCityZones(ada, 1);
    expect(mine.every((zone) => zone.conqueredAt?.startsWith("2025-12-22") && zone.remainingMeters === 0)).toBe(true);
    expect((await service.getHome(ada)).latestZone).toBeNull();
    expect((await service.refreshForUser(ada)).newZones).toEqual([]);
  });

  it("are no news when an old run conquers them at the next import", async () => {
    await areas.replaceArea(city(1, 8));
    const ada = await runner("Ada");
    await runStreets(ada, allRows, { at: new Date("2025-12-22T10:00:00Z") });

    expect((await service.refreshForUser(ada)).newZones).toEqual([]);
    expect((await zones.listConquests({ userId: ada })).length).toBe(3);
  });

  it("give titles from Cityfil's own runs only, to runners in the rankings, unnamed when private", async () => {
    await areas.replaceArea(city(2, 3));
    const [ada, bob, cleo] = [await runner("Ada"), await runner("Bob"), await runner("Cleo")];
    await runStreets(ada, [0, 1, 2], { source: "strava" });
    await service.refreshForUser(ada);

    // Ada's comes from Strava: hers to see, no title for anyone to read.
    expect((await service.getCityZones(ada, 2)).zones[0]).toMatchObject({
      share: expect.closeTo(1, 9),
      founder: null,
      keeper: null,
    });
    expect((await service.getCityZones(bob, 2)).zones[0]).toMatchObject({ founder: null, keeper: null });

    await runStreets(bob, [0, 1, 2]);
    await service.refreshForUser(bob);
    await runStreets(cleo, [0]);
    expect((await service.getCityZones(cleo, 2)).zones[0]).toMatchObject({
      founder: { isYou: false, displayName: null },
      keeper: { isYou: false, displayName: null },
    });
    await users.updateVisibility(bob, "public");
    expect((await service.getCityZones(cleo, 2)).zones[0]!.founder).toEqual({ isYou: false, displayName: "Bob" });

    await users.updateRankingPreferences(bob, { appearInRankings: false });
    expect((await service.getCityZones(cleo, 2)).zones[0]).toMatchObject({
      founder: null,
      keeper: { isYou: true, displayName: "Cleo" },
    });
  });

  it("count the weeks with a new street, not those that only repeat one", async () => {
    await areas.replaceArea(city(2, 3));
    const ada = await runner("Ada");
    const weeksAgo = (weeks: number) => new Date(NOW.getTime() - weeks * 7 * 86_400_000);
    await runStreets(ada, [0], { at: weeksAgo(2), to: 0.5 });
    await runStreets(ada, [0], { at: weeksAgo(1), from: 0.5 });
    // The same street again this week: nothing new.
    await runStreets(ada, [0], { at: NOW });

    await service.refreshForUser(ada);
    expect((await service.getHome(ada)).streak).toEqual({ weeks: 2, doneThisWeek: false });
  });
});

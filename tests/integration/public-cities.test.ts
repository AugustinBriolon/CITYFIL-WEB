import polyline from "@mapbox/polyline";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAreaRepository, type AreaImport } from "@/server/repositories/area-repository";
import { createCoverageRepository } from "@/server/repositories/coverage-repository";
import { createPublicCityRepository, NEWCOMER_STREETS_TTL_MS } from "@/server/repositories/public-city-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { toActivityRecord } from "@/server/strava/run-activity";
import type { CityStreetFiles, CityStreets } from "@/server/streets/city-street-files";

import { buildStravaActivity } from "../fixtures/strava";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const areas = createAreaRepository(testDatabase.database);
const coverage = createCoverageRepository(testDatabase.database);
const activities = createActivityRepository(testDatabase.database);
const accounts = createStravaAccountRepository(testDatabase.database);
const publicCities = createPublicCityRepository(testDatabase.database);

/** A 0.01° square city starting at `west`, with two east–west streets. */
function squareCity(osmRelationId: number, name: string, west: number, inseeCode: string | null = null): AreaImport {
  const east = west + 0.01;
  return {
    osmRelationId,
    name,
    adminLevel: 8,
    inseeCode,
    countryCode: "FR",
    boundaryLines: [
      [
        [west, 48.0],
        [east, 48.0],
        [east, 48.01],
        [west, 48.01],
        [west, 48.0],
      ],
    ],
    streets: [
      {
        osmWayId: osmRelationId * 10 + 1,
        name: "Rue Longue",
        highway: "residential",
        coordinates: line(west, east, 48.005),
      },
      {
        osmWayId: osmRelationId * 10 + 2,
        name: "Rue Courte",
        highway: "residential",
        coordinates: line(west, west + 0.004, 48.002),
      },
    ],
  };
}

function line(fromLongitude: number, toLongitude: number, latitude: number): [number, number][] {
  return [
    [fromLongitude, latitude],
    [(fromLongitude + toLongitude) / 2, latitude],
    [toLongitude, latitude],
  ];
}

async function runAlong(userId: string, osmRelationId: number, coordinates: [number, number][]) {
  const encoded = polyline.encode(coordinates.map(([longitude, latitude]) => [latitude, longitude]));
  await activities.upsertMany([
    toActivityRecord(buildStravaActivity({ id: "501", map: { summary_polyline: encoded } }), userId),
  ]);
  await testDatabase.database.execute(
    sql`INSERT INTO user_cities (user_id, osm_relation_id, name) VALUES (${userId}, ${osmRelationId}, 'x')`,
  );
  while ((await coverage.matchPendingActivities()) > 0);
}

describe("public city pages", () => {
  beforeEach(async () => {
    await testDatabase.reset();
  });

  afterAll(async () => {
    await testDatabase.close();
  });

  it("gives each city a slug once, falling back to its département when the name is taken", async () => {
    await areas.replaceArea(squareCity(2001, "Saint-Denis", 2.0, "93066"));
    await areas.replaceArea(squareCity(2002, "Saint-Denis", 3.0, "97411"));
    await areas.replaceArea(squareCity(2001, "Saint-Denis (renamed)", 2.0, "93066"));

    const cities = await publicCities.listCities();
    expect(cities.map(({ slug, inseeCode }) => [slug, inseeCode]).sort()).toEqual([
      ["saint-denis", "93066"],
      ["saint-denis-974", "97411"],
    ]);
  });

  it("counts streets and runners, and keeps the streets nobody has run", async () => {
    await areas.replaceArea(squareCity(2001, "Squareville", 2.0));
    const user = await accounts.createWithUser(
      { displayName: "Runner", avatarUrl: null },
      { athleteId: "77", accessTokenEncrypted: "a", refreshTokenEncrypted: "r", tokenExpiresAt: new Date() },
    );
    await runAlong(user.id, 2001, line(2.0, 2.01, 48.005));

    const city = await publicCities.findBySlug("squareville");
    expect(city).toMatchObject({ name: "Squareville", streetCount: 2, runnerCount: 1, countryCode: "FR" });
    expect(city!.streetLengthMeters).toBeGreaterThan(1000);

    const covered = await publicCities.communityCoveredMeters(city!.areaId);
    expect(covered).toBeGreaterThan(0);
    expect(await publicCities.communityCoveredMetersByCity([city!.areaId, 9999])).toEqual(
      new Map([[city!.areaId, covered]]),
    );
    expect(covered).toBeGreaterThan(650);
    expect(covered).toBeLessThan(city!.streetLengthMeters);

    expect(await publicCities.listLongestStreets(city!.areaId, { neverRun: true, limit: 5 })).toEqual([
      { name: "Rue Courte", lengthMeters: expect.any(Number) },
    ]);
    const longest = await publicCities.listLongestStreets(city!.areaId, { neverRun: false, limit: 5 });
    expect(longest.map(({ name }) => name)).toEqual(["Rue Longue", "Rue Courte"]);
  });

  it("finds the cities that share a border, draws the streets, and hides unknown slugs", async () => {
    await areas.replaceArea(squareCity(2001, "Ouest", 2.0));
    await areas.replaceArea(squareCity(2002, "Est", 2.01));
    await areas.replaceArea(squareCity(2003, "Loin", 2.5));

    expect(await publicCities.listNeighbours(2001, 8)).toEqual([{ slug: "est", name: "Est" }]);
    const map = await publicCities.streetMap(2001);
    expect(map?.path).toMatch(/^M/);
    expect(map?.viewBox.split(" ")).toHaveLength(4);
    expect(await publicCities.findBySlug("nowhere")).toBeNull();
  });

  it("plans a loop for a newcomer from the street nearest the centre", async () => {
    await areas.replaceArea(squareCity(2001, "Squareville", 2.0));

    const start = await publicCities.routeStart(2001);
    expect(start?.streetName).toBe("Rue Longue");

    const loop = await publicCities.planNewcomerLoop(2001, 1_000, start!);
    expect(loop?.pathMeters).toBeGreaterThan(300);
    expect(loop?.coordinates.length).toBeGreaterThan(1);
    expect(loop?.streetNames[0]).toBe("Rue Longue");
  });

  it("plans from the city's file what it plans from the database, and rewrites it on a new import (ADR 0068)", async () => {
    const stored = new Map<number, CityStreets>();
    let writes = 0;
    const files: CityStreetFiles = {
      read: async (areaId) => stored.get(areaId) ?? null,
      write: async (areaId, streets) => {
        writes += 1;
        stored.set(areaId, streets);
      },
    };
    // A clock that always moves on: every loop asks for the streets again.
    let clock = 0;
    const fromFile = createPublicCityRepository(
      testDatabase.database,
      undefined,
      () => (clock += NEWCOMER_STREETS_TTL_MS + 1),
      files,
    );
    await areas.replaceArea(squareCity(2001, "Squareville", 2.0));
    await areas.replaceArea(squareCity(2002, "Nextville", 2.01));
    const start = await publicCities.routeStart(2001);

    const fromDatabase = await publicCities.planNewcomerLoop(2001, 1_000, start!);
    expect(await fromFile.planNewcomerLoop(2001, 1_000, start!)).toEqual(fromDatabase);
    expect(await fromFile.planNewcomerLoop(2001, 1_000, start!)).toEqual(fromDatabase);
    expect(writes).toBe(1);
    // The neighbour's streets along the boundary are in the file too.
    expect(new Set(stored.get(2001)!.streets.map((street) => street.areaId))).toEqual(new Set([2001, 2002]));

    await areas.replaceArea(squareCity(2002, "Nextville", 2.01));
    expect(await fromFile.planNewcomerLoop(2001, 1_000, start!)).not.toBeNull();
    expect(writes).toBe(2);
  });

  it("loads a city's streets once for the loops planned within minutes (ADR 0065)", async () => {
    let clock = 0;
    const repository = createPublicCityRepository(testDatabase.database, undefined, () => clock);
    await areas.replaceArea(squareCity(2001, "Squareville", 2.0));
    const start = await repository.routeStart(2001);
    expect(await repository.planNewcomerLoop(2001, 1_000, start!)).not.toBeNull();

    // The streets are gone from the database: only the ones already loaded can plan the next loop.
    await testDatabase.reset();
    expect(await repository.planNewcomerLoop(2001, 2_000, start!)).not.toBeNull();

    clock = NEWCOMER_STREETS_TTL_MS + 1;
    expect(await repository.planNewcomerLoop(2001, 1_000, start!)).toBeNull();
  });
});

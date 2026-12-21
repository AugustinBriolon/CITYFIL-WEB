import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const activities = createActivityRepository(testDatabase.database);
const accounts = createStravaAccountRepository(testDatabase.database);

const tokens = {
  accessTokenEncrypted: "encrypted-access",
  refreshTokenEncrypted: "encrypted-refresh",
  tokenExpiresAt: new Date("2026-12-14T18:00:00Z"),
};

const run = (userId: string, externalId = "planet-run-3f1c9a2b-0d4e") => ({
  userId,
  externalId,
  name: "Morning run",
  sportType: "Run",
  startDate: new Date("2026-12-14T07:00:00Z"),
  distanceMeters: 5000,
  movingTimeSeconds: 1500,
  elevationGainMeters: 12,
  summaryPolyline: "_p~iF~ps|U_ulLnnqC",
  fullPolyline: "_p~iF~ps|U_ulLnnqC",
  manual: false,
  deviceName: "Cityfil",
});

describe("runs recorded in the app", () => {
  beforeEach(testDatabase.reset);
  afterAll(testDatabase.close);

  it("get negative ids, once per external id and runner", async () => {
    const ada = await accounts.createWithUser({ displayName: "Ada", avatarUrl: null }, { athleteId: "81", ...tokens });
    const bob = await accounts.createWithUser({ displayName: "Bob", avatarUrl: null }, { athleteId: "82", ...tokens });

    const first = await activities.insertRecorded(run(ada.id));
    const retried = await activities.insertRecorded(run(ada.id));
    const other = await activities.insertRecorded(run(bob.id));

    expect(Number(first)).toBeLessThan(0);
    expect(retried).toBe(first);
    expect(other).not.toBe(first);
    expect((await activities.listByUser(ada.id)).map((row) => row.source)).toEqual(["cityfil"]);
  });

  it("are not imported a second time when their Strava copy comes back", async () => {
    const ada = await accounts.createWithUser({ displayName: "Ada", avatarUrl: null }, { athleteId: "81", ...tokens });
    const recorded = await activities.insertRecorded(run(ada.id));

    await activities.upsertMany([
      { ...run(ada.id, "planet-run-3f1c9a2b-0d4e.gpx"), stravaActivityId: "16000000001" },
      { ...run(ada.id, "garmin_push_1"), stravaActivityId: "16000000002", startDate: new Date("2026-12-15T07:00:00Z") },
    ]);

    expect((await activities.listByUser(ada.id)).map((row) => row.stravaActivityId).sort()).toEqual(
      [recorded, "16000000002"].sort(),
    );
  });

  const at = (time: string) => new Date(`2026-12-14T${time}Z`);
  const workout = (userId: string, id: string, startDate: Date) => ({
    ...run(userId, `health-${id}`),
    name: "Running",
    startDate,
    deviceName: "Apple Watch",
  });

  it("read from Apple Health replace their Strava copy, keep its name, and stay out of its next import", async () => {
    const ada = await accounts.createWithUser({ displayName: "Ada", avatarUrl: null }, { athleteId: "81", ...tokens });
    const strava = { ...run(ada.id, "garmin_push_1"), stravaActivityId: "16000000002" };
    const evening = { ...run(ada.id, "garmin_push_2"), stravaActivityId: "16000000003", startDate: at("18:00:00") };
    await activities.upsertMany([strava, evening]);

    // The watch started 20 s before Strava's trimmed version.
    expect(await activities.insertFromHealth(ada.id, [workout(ada.id, "a", at("06:59:40"))])).toBe(1);
    await activities.upsertMany([strava, evening]);

    const stored = await activities.listByUser(ada.id);
    expect(stored.map((row) => [row.source, row.name, row.externalId])).toEqual([
      ["cityfil", "Morning run", "health-a"],
      ["strava", "Morning run", "garmin_push_2"],
    ]);
  });

  it("read from Apple Health count once, whoever recorded them and however often they are sent", async () => {
    const ada = await accounts.createWithUser({ displayName: "Ada", avatarUrl: null }, { athleteId: "81", ...tokens });
    const bob = await accounts.createWithUser({ displayName: "Bob", avatarUrl: null }, { athleteId: "82", ...tokens });
    await activities.insertRecorded(run(ada.id));
    const batch = [workout(ada.id, "a", at("07:00:10")), workout(ada.id, "b", at("12:00:00"))];

    const counts = await Promise.all([
      activities.insertFromHealth(ada.id, batch),
      activities.insertFromHealth(ada.id, batch),
    ]);

    expect(counts.sort()).toEqual([0, 1]);
    expect(await activities.countForUser(ada.id)).toBe(2);
    expect(await activities.insertFromHealth(bob.id, [workout(bob.id, "a", at("07:00:10"))])).toBe(1);
  });
});

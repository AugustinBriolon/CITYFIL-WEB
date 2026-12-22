import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createActivityRepository } from "@/server/repositories/activity-repository";
import { createAppleAccountRepository } from "@/server/repositories/apple-account-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { createUserRepository } from "@/server/repositories/user-repository";

import { createTestDatabase } from "./test-database";

const testDatabase = createTestDatabase();
const appleAccounts = createAppleAccountRepository(testDatabase.database);
const accounts = createStravaAccountRepository(testDatabase.database);
const activities = createActivityRepository(testDatabase.database);
const users = createUserRepository(testDatabase.database);

const ada = { displayName: "Ada", avatarUrl: null };
const apple = { subject: "apple-1", refreshTokenEncrypted: null };
const tokens = {
  accessTokenEncrypted: "encrypted-access",
  refreshTokenEncrypted: "encrypted-refresh",
  tokenExpiresAt: new Date("2026-12-14T18:00:00Z"),
};

describe("accounts opened with Apple", () => {
  beforeEach(testDatabase.reset);
  afterAll(testDatabase.close);

  it("make one runner out of first sign-ins sent together", async () => {
    const ids = await Promise.all(Array.from({ length: 5 }, () => appleAccounts.createWithUser(ada, apple)));

    expect(new Set(ids).size).toBe(1);
    expect(await testDatabase.database.query.users.findMany()).toHaveLength(1);
  });

  it("go with their user", async () => {
    const userId = await appleAccounts.createWithUser(ada, apple);
    await users.delete(userId);

    expect(await appleAccounts.findBySubject("apple-1")).toBeUndefined();
  });

  it("take one athlete, and keep Cityfil's own runs when Strava leaves", async () => {
    const userId = await appleAccounts.createWithUser(ada, apple);
    const run = {
      userId,
      name: "Morning run",
      sportType: "Run",
      startDate: new Date("2026-12-14T07:00:00Z"),
      distanceMeters: 5000,
      movingTimeSeconds: 1500,
      elevationGainMeters: 12,
      summaryPolyline: "_p~iF~ps|U_ulLnnqC",
    };

    expect(await accounts.createForUser(userId, { athleteId: "81", ...tokens })).toBe(true);
    expect(await accounts.createForUser(userId, { athleteId: "82", ...tokens })).toBe(false);
    await activities.upsertMany([{ ...run, stravaActivityId: "16000000001" }]);
    const own = await activities.insertRecorded({ ...run, externalId: "planet-run-3f1c9a2b-0d4e" });
    await accounts.unlink("81");

    expect(await accounts.findByUserId(userId)).toBeUndefined();
    expect((await activities.listByUser(userId)).map((row) => row.stravaActivityId)).toEqual([own]);
  });

  it("give an athlete to one account only, even when two ask at once", async () => {
    const ids = await Promise.all(
      ["apple-1", "apple-2"].map((subject) => appleAccounts.createWithUser(ada, { ...apple, subject })),
    );

    const linked = await Promise.all(ids.map((id) => accounts.createForUser(id, { athleteId: "81", ...tokens })));

    expect(linked.filter(Boolean)).toHaveLength(1);
    expect(await testDatabase.database.query.stravaAccounts.findMany()).toHaveLength(1);
  });

  it("leave nothing of a disconnected athlete behind, even from an import still in flight", async () => {
    const before = await appleAccounts.createWithUser({ ...ada, avatarUrl: "https://strava.example/ada.jpg" }, apple);
    const after = await appleAccounts.createWithUser(ada, { ...apple, subject: "apple-2" });
    const run = {
      stravaActivityId: "16000000001",
      name: "Morning run",
      sportType: "Run",
      startDate: new Date("2026-12-14T07:00:00Z"),
      distanceMeters: 5000,
      movingTimeSeconds: 1500,
      elevationGainMeters: 12,
      summaryPolyline: "_p~iF~ps|U_ulLnnqC",
    };
    await accounts.createForUser(before, { athleteId: "81", ...tokens });

    await Promise.all([activities.upsertMany([{ ...run, userId: before }]), accounts.unlink("81")]);
    await activities.upsertMany([{ ...run, userId: before }]);

    expect(await activities.countForUser(before)).toBe(0);
    expect((await users.findById(before))?.avatarUrl).toBeNull();
    // The athlete is free to join another account, with their runs.
    expect(await accounts.createForUser(after, { athleteId: "81", ...tokens })).toBe(true);
    await activities.upsertMany([{ ...run, userId: after }]);
    expect(await activities.countForUser(after)).toBe(1);
  });
});

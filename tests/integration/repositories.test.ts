import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createAccountSummaryRepository } from "@/server/repositories/account-summary-repository";
import { createActivityRepository } from "@/server/repositories/activity-repository";
import { newSavedRouteSchema, SAVED_ROUTE_LIMIT } from "@/lib/routes/saved-route";
import { createConquestRepository } from "@/server/repositories/conquest-repository";
import { createPushDeviceRepository, MAX_PUSH_DEVICES_PER_RUNNER } from "@/server/repositories/push-device-repository";
import { createRunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import { createSavedRouteRepository } from "@/server/repositories/saved-route-repository";
import { createStravaAccountRepository } from "@/server/repositories/strava-account-repository";
import { createUserCityRepository } from "@/server/repositories/user-city-repository";
import { createUsageRepository } from "@/server/repositories/usage-repository";
import { createUserRepository } from "@/server/repositories/user-repository";
import { toActivityRecord } from "@/server/strava/run-activity";

import savedRouteFixture from "../fixtures/saved-route.json";
import { buildStravaActivity } from "../fixtures/strava";

import { createTestDatabase, rowsHolding as rowsHoldingIn } from "./test-database";

const testDatabase = createTestDatabase();
const users = createUserRepository(testDatabase.database);
const accounts = createStravaAccountRepository(testDatabase.database);
const activities = createActivityRepository(testDatabase.database);
const userCities = createUserCityRepository(testDatabase.database);
const accountSummaries = createAccountSummaryRepository(testDatabase.database);
const pushDevices = createPushDeviceRepository(testDatabase.database);
const savedRoutes = createSavedRouteRepository(testDatabase.database);
const runnerStats = createRunnerStatsRepository(testDatabase.database);
const conquests = createConquestRepository(testDatabase.database);
const usage = createUsageRepository(testDatabase.database);
const newRoute = newSavedRouteSchema.parse(savedRouteFixture);
const rowsHolding = (value: string) => rowsHoldingIn(testDatabase.database, value);

const tokens = {
  accessTokenEncrypted: "encrypted-access",
  refreshTokenEncrypted: "encrypted-refresh",
  tokenExpiresAt: new Date("2026-09-16T18:00:00Z"),
};

function linkAthlete(athleteId: number, displayName = "Ada") {
  return accounts.createWithUser({ displayName, avatarUrl: null }, { athleteId: String(athleteId), ...tokens });
}

describe("Postgres repositories", () => {
  beforeEach(async () => {
    await testDatabase.reset();
  });

  afterAll(async () => {
    await testDatabase.close();
  });

  it("lists the Strava accounts to review, never reviewed first, without those importing or refusing (ADR 0114)", async () => {
    const day = (date: number) => new Date(Date.UTC(2027, 0, date));
    for (const athleteId of ["71", "72", "73", "74", "75", "76"]) await linkAthlete(Number(athleteId));
    for (const athleteId of ["71", "72", "73", "74", "75"]) await accounts.markSynced(athleteId, day(1));
    await accounts.markReviewed("71", day(2), 0);
    await accounts.markReviewed("73", day(8), 0);
    await accounts.setHistorySyncPage("74", 2);
    await accounts.markActivityAccessDenied("75", day(1));

    expect((await accounts.listReviewDue(day(5))).map(({ athleteId }) => athleteId)).toEqual(["72", "71"]);

    await accounts.markReviewed("72", day(9), 3);
    expect(await accounts.findByAthleteId("72")).toMatchObject({ reviewedAt: day(9), unconfirmedRuns: 3 });
  });

  describe("saved routes", () => {
    it("gives a route back as it was saved, newest first in the list", async () => {
      const ada = await linkAthlete(61);
      const first = await savedRoutes.create(ada.id, newRoute);
      const second = await savedRoutes.create(ada.id, { ...newRoute, name: "Evening loop" });

      expect((await savedRoutes.listForUser(ada.id)).map((route) => route.name)).toEqual([
        "Evening loop",
        newRoute.name,
      ]);
      expect(second).not.toHaveProperty("plan");
      expect(await savedRoutes.find(ada.id, first!.id)).toMatchObject({ ...newRoute, schemaVersion: 1 });
    });

    it("outlines a long route within a few metres, with a fraction of its points", async () => {
      const ada = await linkAthlete(66);
      // A street walk as the planner stores it: a point every few metres, straight stretches and turns.
      const walk = Array.from({ length: 2_000 }, (_, step): [number, number] => {
        const block = Math.floor(step / 100);
        const along = (step % 100) * 0.00003;
        const east = 2.44 + Math.ceil(block / 2) * 0.003;
        const north = 48.86 + Math.floor(block / 2) * 0.003 + Math.sin(step) * 0.00001;
        return block % 2 === 0 ? [east + along, north] : [east, north + along];
      });
      const street = { type: "LineString" as const, coordinates: walk };
      const features = [{ type: "Feature" as const, properties: { kind: "route" as const }, geometry: street }];
      const route = await savedRoutes.create(ada.id, {
        ...newRoute,
        plan: { streets: { type: "FeatureCollection", features } },
      });

      const [listed] = await savedRoutes.listForUser(ada.id);
      expect(listed!.outline).toEqual(route!.outline);
      expect(listed!.outline.coordinates.flat().length).toBeLessThan(200);
      // PostGIS judges the shape, in metres (Lambert 93), against the streets as stored.
      const inMetres = (geometry: unknown) =>
        sql`ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}::text), 4326), 2154)`;
      const [gap] = await testDatabase.database.execute<{ meters: number }>(
        sql`SELECT ST_HausdorffDistance(${inMetres(listed!.outline)}, ${inMetres(street)}, 0.1) AS meters`,
      );
      expect(gap!.meters).toBeLessThan(5);
    });

    it("outlines every line of a route made of several streets", async () => {
      const ada = await linkAthlete(67);

      expect((await savedRoutes.create(ada.id, newRoute))!.outline).toEqual(savedRouteFixture.outline);
    });

    it("never shows or deletes another runner's route", async () => {
      const ada = await linkAthlete(62, "Ada");
      const bob = await linkAthlete(63, "Bob");
      const route = await savedRoutes.create(ada.id, newRoute);

      expect(await savedRoutes.find(bob.id, route!.id)).toBeUndefined();
      expect(await savedRoutes.delete(bob.id, route!.id)).toBe(false);
      expect(await savedRoutes.listForUser(bob.id)).toEqual([]);
      expect(await savedRoutes.delete(ada.id, route!.id)).toBe(true);
      expect(await savedRoutes.listForUser(ada.id)).toEqual([]);
    });

    it("never keeps more than the limit, even when saves arrive together", async () => {
      const ada = await linkAthlete(65);
      await Promise.all(Array.from({ length: SAVED_ROUTE_LIMIT + 10 }, () => savedRoutes.create(ada.id, newRoute)));

      expect(await savedRoutes.listForUser(ada.id)).toHaveLength(SAVED_ROUTE_LIMIT);
    });

    it("stops at the limit, and drops a runner's routes with the account", async () => {
      const ada = await linkAthlete(64);
      for (let kept = 0; kept < SAVED_ROUTE_LIMIT; kept += 1) await savedRoutes.create(ada.id, newRoute);

      expect(await savedRoutes.create(ada.id, newRoute)).toBeNull();
      await users.delete(ada.id);
      expect(await savedRoutes.listForUser(ada.id)).toEqual([]);
    });
  });

  describe("account deletion", () => {
    it("leaves no row anywhere that holds the runner's id", async () => {
      const ada = await linkAthlete(71, "Ada");
      await savedRoutes.create(ada.id, newRoute);
      await pushDevices.register(ada.id, {
        token: "d".repeat(64),
        topic: "run.cityfil.app",
        environment: "production",
        locale: "fr-FR",
      });
      const at = new Date();
      await usage.record(ada.id, "sync", at, new Date(at.getTime() - 60_000));
      await usage.record("ip:anonymous", "sync", at, new Date(at.getTime() - 60_000));
      expect(await rowsHolding(ada.id)).toEqual(
        expect.arrayContaining(["users.id", "strava_accounts.user_id", "usage_events.subject_key"]),
      );

      await users.delete(ada.id);

      expect(await rowsHolding(ada.id)).toEqual([]);
      expect(await rowsHolding("ip:anonymous")).toEqual(["usage_events.subject_key"]);
    });
  });

  describe("push devices", () => {
    const device = {
      token: "c".repeat(64),
      topic: "run.cityfil.app",
      environment: "production" as const,
      locale: "fr-FR",
    };

    it("moves a device to the runner who signs in on it last, and drops it with the account", async () => {
      const ada = await linkAthlete(51, "Ada");
      const bob = await linkAthlete(52, "Bob");

      await pushDevices.register(ada.id, device);
      await pushDevices.register(bob.id, { ...device, environment: "sandbox" });

      expect(await pushDevices.listForUser(ada.id)).toEqual([]);
      expect(await pushDevices.listForUser(bob.id)).toEqual([{ ...device, environment: "sandbox" }]);

      await users.delete(bob.id);
      expect(await pushDevices.listForUser(bob.id)).toEqual([]);
    });

    it("keeps a runner's most recently registered devices only", async () => {
      const ada = await linkAthlete(55, "Ada");
      const tokens = Array.from({ length: MAX_PUSH_DEVICES_PER_RUNNER + 2 }, (_, index) =>
        index.toString(16).padStart(64, "0"),
      );
      for (const token of tokens) await pushDevices.register(ada.id, { ...device, token });

      const kept = (await pushDevices.listForUser(ada.id)).map(({ token }) => token);
      expect(kept.sort()).toEqual(tokens.slice(2).sort());
    });

    it("only lets the device's runner unregister it", async () => {
      const ada = await linkAthlete(53, "Ada");
      const bob = await linkAthlete(54, "Bob");
      await pushDevices.register(ada.id, device);

      await pushDevices.unregister(bob.id, device.token);
      expect(await pushDevices.listForUser(ada.id)).toHaveLength(1);

      await pushDevices.unregister(ada.id, device.token);
      expect(await pushDevices.listForUser(ada.id)).toEqual([]);
    });
  });

  describe("quiet runners", () => {
    const phone = { token: "d".repeat(64), topic: "run.cityfil.app", environment: "production" as const, locale: "fr" };
    const run = (id: string, userId: string, start: string) =>
      toActivityRecord(buildStravaActivity({ id, start_date: start }), userId);

    it("lists a reachable quiet runner on day 4, again every 3 days, and gives up after 14", async () => {
      const quiet = await linkAthlete(61, "Quiet");
      const active = await linkAthlete(62, "Active");
      const unreachable = await linkAthlete(63, "No phone");
      await pushDevices.register(quiet.id, phone);
      await pushDevices.register(active.id, { ...phone, token: "e".repeat(64) });
      await activities.upsertMany([
        run("1", quiet.id, "2026-11-20T07:00:00Z"),
        run("2", quiet.id, "2026-12-01T07:00:00Z"),
        run("3", active.id, "2026-12-15T07:00:00Z"),
        run("4", unreachable.id, "2026-11-01T07:00:00Z"),
      ]);
      const day = 86_400_000;
      // The window the service asks for on a given evening.
      const at = (iso: string) => {
        const now = new Date(iso).getTime();
        return {
          quietSince: new Date(now - 4 * day),
          remindedBefore: new Date(now - 3 * day + 3_600_000),
          givenUpBefore: new Date(now - 14 * day),
        };
      };
      const listed = async (iso: string) => (await users.listQuietRunners(at(iso), 10)).map(({ userId }) => userId);

      expect(await users.listQuietRunners(at("2026-12-07T17:00:00Z"), 10)).toEqual([
        { userId: quiet.id, lastRunAt: new Date("2026-12-01T07:00:00Z") },
      ]);
      await users.markNudged(quiet.id, new Date("2026-12-07T17:00:00Z"));
      expect(await listed("2026-12-08T17:00:00Z")).toEqual([]);
      expect(await listed("2026-12-10T17:00:00Z")).toEqual([quiet.id]);

      // Reminded on day 13; by day 16 the spell is past 14 days: no more.
      await users.markNudged(quiet.id, new Date("2026-12-13T17:00:00Z"));
      expect(await listed("2026-12-16T17:00:00Z")).not.toContain(quiet.id);

      // A new run starts a new spell.
      await activities.upsertMany([run("5", quiet.id, "2026-12-17T07:00:00Z")]);
      expect(await listed("2026-12-21T17:00:00Z")).toContain(quiet.id);
      expect(await listed("2026-12-21T17:00:00Z")).not.toContain(unreachable.id);
    });
  });

  describe("runner stats and badges", () => {
    const figures = {
      uniqueMeters: 12_400,
      communesExplored: 2,
      citiesCompleted: 1,
      seasonId: "2026-12",
      seasonNewMeters: 0,
    };

    it("keeps one stats row per runner, replaced on each refresh", async () => {
      const ada = await linkAthlete(64, "Ada");

      await runnerStats.upsertStats({ userId: ada.id, ...figures, seasonMeters: 3_000 });
      await runnerStats.upsertStats({ userId: ada.id, ...figures, seasonMeters: 6_000 });

      expect(await runnerStats.findStats(ada.id)).toMatchObject({ ...figures, seasonMeters: 6_000 });
    });

    it("keeps the first unlock date of a badge and adds only new ones", async () => {
      const ada = await linkAthlete(65, "Ada");
      const first = new Date("2026-12-01T08:00:00Z");
      const later = new Date("2026-12-09T08:00:00Z");

      await runnerStats.insertBadgesIfAbsent(ada.id, ["explorer:10"], first);
      await runnerStats.insertBadgesIfAbsent(ada.id, ["explorer:10", "explorer:25"], later);
      await runnerStats.insertBadgesIfAbsent(ada.id, [], later);

      expect(await runnerStats.listBadges(ada.id)).toEqual([
        { userId: ada.id, badgeId: "explorer:10", unlockedAt: first, worn: false },
        { userId: ada.id, badgeId: "explorer:25", unlockedAt: later, worn: false },
      ]);
    });

    it("wears one badge at a time, among those held, and takes it off", async () => {
      const ada = await linkAthlete(72, "Ada");
      const bob = await linkAthlete(73, "Bob");
      await runnerStats.insertBadgesIfAbsent(ada.id, ["explorer:10", "explorer:25"], new Date());
      await runnerStats.insertBadgesIfAbsent(bob.id, ["explorer:10"], new Date());
      const wornIds = async () =>
        (await runnerStats.listWornBadges([ada.id, bob.id])).map((row) => [row.userId, row.badgeId]);

      expect(await wornIds()).toEqual([]);
      expect(await runnerStats.wearBadge(ada.id, "explorer:10")).toBe(true);
      expect(await runnerStats.wearBadge(ada.id, "explorer:25")).toBe(true);
      expect(await wornIds()).toEqual([[ada.id, "explorer:25"]]);

      expect(await runnerStats.wearBadge(ada.id, "explorer:500")).toBe(false);
      expect(await wornIds()).toEqual([[ada.id, "explorer:25"]]);

      expect(await runnerStats.wearBadge(ada.id, null)).toBe(true);
      expect(await wornIds()).toEqual([]);
      expect(await runnerStats.listWornBadges([])).toEqual([]);
    });

    it("keeps one badge worn when two devices choose at once", async () => {
      const ada = await linkAthlete(74, "Ada");
      await runnerStats.insertBadgesIfAbsent(ada.id, ["explorer:10", "explorer:25"], new Date());

      await Promise.all([runnerStats.wearBadge(ada.id, "explorer:10"), runnerStats.wearBadge(ada.id, "explorer:25")]);

      expect(await runnerStats.listWornBadges([ada.id])).toHaveLength(1);
    });

    it("replaces a finished month's rows, that month's only, and lists months latest first", async () => {
      const ada = await linkAthlete(68, "Ada");
      const bob = await linkAthlete(69, "Bob");
      const at = new Date("2027-01-03T00:05:00Z");

      await runnerStats.replaceSeasonResults("2026-11", [{ userId: ada.id, meters: 4_000 }], at);
      await runnerStats.replaceSeasonResults("2026-12", [{ userId: ada.id, meters: 1_000 }], at);
      await runnerStats.replaceSeasonResults("2026-12", [{ userId: bob.id, meters: 2_000 }], at);

      expect(await runnerStats.listSeasonResults("2026-11")).toMatchObject([{ userId: ada.id, meters: 4_000 }]);
      expect(await runnerStats.listSeasonResults("2026-12")).toEqual([
        { seasonId: "2026-12", userId: bob.id, meters: 2_000, frozenAt: at },
      ]);
      expect(await runnerStats.listFrozenSeasonIds()).toEqual(["2026-12", "2026-11"]);

      await runnerStats.replaceSeasonResults("2026-12", [], at);
      expect(await runnerStats.listFrozenSeasonIds()).toEqual(["2026-11"]);
    });

    it("announces a month to everyone once, however many jobs ask at the same time", async () => {
      const claims = await Promise.all([1, 2, 3].map(() => pushDevices.claimAnnouncement("start:2027-01")));

      expect(claims.filter(Boolean)).toHaveLength(1);
      expect(await pushDevices.claimAnnouncement("final:2026-12")).toBe(true);
    });

    it("keeps the name a runner picked when Strava sends theirs again", async () => {
      const ada = await linkAthlete(70, "Ada Lovelace");
      await users.updateProfile(ada.id, { displayName: "Ada King", avatarUrl: null });
      expect((await users.findById(ada.id))?.displayName).toBe("Ada King");

      await users.chooseName(ada.id, "La Comtesse");
      await users.updateProfile(ada.id, { displayName: "Ada King", avatarUrl: "https://photo.test/ada.jpg" });
      expect(await users.findById(ada.id)).toMatchObject({
        displayName: "La Comtesse",
        nameChosen: true,
        avatarUrl: "https://photo.test/ada.jpg",
      });
    });

    it("lists every runner's row for the board", async () => {
      const ada = await linkAthlete(67, "Ada");
      const bob = await linkAthlete(68, "Bob");
      await runnerStats.upsertStats({ userId: ada.id, ...figures, seasonMeters: 0 });
      await runnerStats.upsertStats({ userId: bob.id, ...figures, seasonMeters: 1 });

      expect((await runnerStats.listStats()).map((row) => row.userId).sort()).toEqual([ada.id, bob.id].sort());
    });

    it("lists a runner's rivals across cities once, and their conquests", async () => {
      const ada = await linkAthlete(69, "Ada");
      const bob = await linkAthlete(70, "Bob");
      const cy = await linkAthlete(71, "Cy");
      await conquests.insertRivalry(1, ada.id, bob.id);
      await conquests.insertRivalry(2, bob.id, ada.id);
      await conquests.insertRivalry(2, cy.id, ada.id);
      await conquests.insertConquestIfAbsent({
        userId: ada.id,
        areaId: 1,
        completedAt: new Date("2026-12-01T08:00:00Z"),
        completionDistanceMeters: 9_000,
      });

      expect((await conquests.listAllRivalIds(ada.id)).sort()).toEqual([bob.id, cy.id].sort());
      expect(await conquests.listAllRivalIds(cy.id)).toEqual([ada.id]);
      expect(await conquests.listConquestsForUser(ada.id)).toEqual([
        expect.objectContaining({ userId: ada.id, areaId: 1, completionDistanceMeters: 9_000 }),
      ]);
      expect(await conquests.listConquestsForUser(bob.id)).toEqual([]);
    });

    it("loses the runner's stats and badges with the runner", async () => {
      const ada = await linkAthlete(66, "Ada");
      await runnerStats.upsertStats({ userId: ada.id, ...figures, seasonMeters: 0 });
      await runnerStats.insertBadgesIfAbsent(ada.id, ["explorer:10"], new Date());

      await users.delete(ada.id);

      expect(await runnerStats.findStats(ada.id)).toBeUndefined();
      expect(await runnerStats.listBadges(ada.id)).toEqual([]);
    });
  });

  describe("ranking preferences", () => {
    it("ranks every existing runner on the full board until they change it", async () => {
      const ada = await linkAthlete(61, "Ada");

      expect(await users.findById(ada.id)).toMatchObject({ appearInRankings: true, rankingScope: "everyone" });
      expect((await users.listRankingAbsences()).optedOut).toEqual(new Set());
    });

    it("saves each preference on its own and lists only the runners who opted out", async () => {
      const ada = await linkAthlete(62, "Ada");
      const bob = await linkAthlete(63, "Bob");

      await users.updateRankingPreferences(ada.id, { appearInRankings: false });
      await users.updateRankingPreferences(bob.id, { rankingScope: "rivals" });
      await users.updateRankingPreferences(bob.id, {});

      expect(await users.findById(ada.id)).toMatchObject({ appearInRankings: false, rankingScope: "everyone" });
      expect(await users.findById(bob.id)).toMatchObject({ appearInRankings: true, rankingScope: "rivals" });
      expect(await users.listRankingAbsences()).toEqual({ optedOut: new Set([ada.id]), anonymous: new Set([bob.id]) });

      await users.updateVisibility(bob.id, "public");
      expect((await users.listRankingAbsences()).anonymous).toEqual(new Set());
    });

    it("dates the agreement to show results, keeps it, and forgets it on going private", async () => {
      const ada = await linkAthlete(67, "Ada");
      const agreedAt = new Date("2027-01-01T12:00:00Z");
      const sharedAt = async () => (await users.findById(ada.id))?.resultsSharedAt;

      await users.updateVisibility(ada.id, "public");
      expect(await sharedAt()).toBeNull();
      await users.updateVisibility(ada.id, "public", agreedAt);
      await users.updateVisibility(ada.id, "public");
      expect(await sharedAt()).toEqual(agreedAt);
      await users.updateVisibility(ada.id, "private");
      expect(await sharedAt()).toBeNull();
    });

    it("leaves out a runner an admin holds or excludes, and takes them back once released", async () => {
      const ada = await linkAthlete(64, "Ada");
      const bob = await linkAthlete(65, "Bob");
      const changedAt = new Date("2026-12-10T12:00:00Z");

      expect(await users.findById(ada.id)).toMatchObject({ rankingStatus: "ranked", rankingStatusChangedAt: null });
      await users.updateRankingStatus(ada.id, "held", changedAt);
      await users.updateRankingStatus(bob.id, "excluded", changedAt);

      expect((await users.listRankingAbsences()).optedOut).toEqual(new Set([ada.id, bob.id]));
      expect(await users.findById(ada.id)).toMatchObject({ rankingStatus: "held", rankingStatusChangedAt: changedAt });
      expect(await accountSummaries.find(bob.id)).toMatchObject({ rankingStatus: "excluded" });

      await users.updateRankingStatus(ada.id, "ranked", changedAt);
      expect((await users.listRankingAbsences()).optedOut).toEqual(new Set([bob.id]));
    });

    it("dates the sign-out of one runner without touching another", async () => {
      const ada = await linkAthlete(66, "Ada");
      const bob = await linkAthlete(67, "Bob");
      const signedOutAt = new Date("2026-12-10T12:00:00Z");

      await users.revokeSessions(ada.id, signedOutAt);

      expect(await users.findById(ada.id)).toMatchObject({ sessionsValidFrom: signedOutAt });
      expect(await users.findById(bob.id)).toMatchObject({ sessionsValidFrom: null });
    });
  });

  describe("strava account ↔ user binding", () => {
    it("creates the user and its Strava account atomically", async () => {
      const user = await linkAthlete(42);

      expect(await users.findById(user.id)).toMatchObject({ displayName: "Ada" });
      expect(await accounts.findByUserId(user.id)).toMatchObject({ athleteId: "42", ...tokens, lastSyncedAt: null });
    });

    it("refuses to bind the same athlete twice and leaves no orphan user", async () => {
      await linkAthlete(42);

      await expect(linkAthlete(42, "Impostor")).rejects.toThrow();

      const orphan = await testDatabase.database.query.users.findFirst({
        where: (table, { eq }) => eq(table.displayName, "Impostor"),
      });
      expect(orphan).toBeUndefined();
    });

    it("rotates tokens and records sync time", async () => {
      await linkAthlete(42);
      const rotated = { ...tokens, accessTokenEncrypted: "rotated" };
      const syncedAt = new Date("2026-09-16T12:00:00Z");

      await accounts.updateTokens("42", rotated);
      await accounts.markSynced("42", syncedAt);

      expect(await accounts.findByAthleteId("42")).toMatchObject({
        accessTokenEncrypted: "rotated",
        lastSyncedAt: syncedAt,
      });
    });

    it("records a refusal of activity access until a sync succeeds or the athlete consents again", async () => {
      await linkAthlete(42);
      const deniedAt = new Date("2026-12-09T16:47:09Z");

      await accounts.markActivityAccessDenied("42", deniedAt);
      expect(await accounts.findByAthleteId("42")).toMatchObject({ activityAccessDeniedAt: deniedAt });

      await accounts.updateTokens("42", tokens);
      expect(await accounts.findByAthleteId("42")).toMatchObject({ activityAccessDeniedAt: null });

      await accounts.markActivityAccessDenied("42", deniedAt);
      await accounts.markSynced("42", new Date("2026-12-10T08:00:00Z"));
      expect(await accounts.findByAthleteId("42")).toMatchObject({ activityAccessDeniedAt: null });
    });

    it("serializes token rotations so each one sees the previous result", async () => {
      await linkAthlete(42);
      const seen: string[] = [];
      const rotateTo = (next: string) => async (current: { refreshTokenEncrypted: string }) => {
        seen.push(current.refreshTokenEncrypted);
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { ...tokens, refreshTokenEncrypted: next };
      };

      await Promise.all([
        accounts.rotateTokens("42", rotateTo("first")),
        accounts.rotateTokens("42", rotateTo("second")),
      ]);

      // The second rotation waited for the lock and read the first one's write, not the original token.
      expect(seen[0]).toBe("encrypted-refresh");
      expect(["first", "second"]).toContain(seen[1]);
      await expect(accounts.rotateTokens("999", rotateTo("x"))).resolves.toBe(false);
    });
  });

  describe("activities", () => {
    it("upserts runs idempotently and lists them chronologically", async () => {
      const user = await linkAthlete(42);
      const later = toActivityRecord(buildStravaActivity({ id: "2", start_date: "2026-09-02T06:00:00Z" }), user.id);
      const earlier = toActivityRecord(buildStravaActivity({ id: "1", start_date: "2026-09-01T06:00:00Z" }), user.id);

      await activities.upsertMany([later, earlier]);
      await activities.upsertMany([{ ...later, name: "Renamed" }]);

      const runs = await activities.listByUser(user.id);
      expect(runs.map((run) => [run.stravaActivityId, run.name])).toEqual([
        ["1", "Morning Run"],
        ["2", "Renamed"],
      ]);
    });

    it("lists runs without their full trace, which stays in the database", async () => {
      const user = await linkAthlete(42);
      await activities.upsertMany([toActivityRecord(buildStravaActivity({ id: "1" }), user.id)]);
      await activities.setFullTrace("1", "_p~iF~ps|U_ulLnnqC");

      const [run] = await activities.listByUser(user.id);
      expect(run).toMatchObject({ stravaActivityId: "1" });
      expect(run).not.toHaveProperty("fullPolyline");
    });

    it("stores 64-bit Strava ids without losing precision", async () => {
      const bigId = "9223372036854775783";
      const user = await accounts.createWithUser(
        { displayName: "Ada", avatarUrl: null },
        { athleteId: bigId, ...tokens },
      );
      await activities.upsertMany([toActivityRecord(buildStravaActivity({ id: bigId }), user.id)]);

      expect((await accounts.findByAthleteId(bigId))?.userId).toBe(user.id);
      expect((await activities.listByUser(user.id)).map((run) => run.stravaActivityId)).toEqual([bigId]);

      await activities.deleteForUser(user.id, bigId);
      expect(await activities.listByUser(user.id)).toEqual([]);
    });

    it("never moves an existing activity to another user", async () => {
      const owner = await linkAthlete(42);
      const intruder = await linkAthlete(7, "Grace");
      const record = toActivityRecord(buildStravaActivity({ id: "1" }), owner.id);

      await activities.upsertMany([record]);
      await activities.upsertMany([{ ...record, userId: intruder.id, name: "Hijacked" }]);

      expect(await activities.listByUser(intruder.id)).toEqual([]);
      expect((await activities.listByUser(owner.id))[0]).toMatchObject({ name: "Morning Run" });
      expect([await activities.countForUser(owner.id), await activities.countForUser(intruder.id)]).toEqual([1, 0]);
    });

    it("stores an activity's provenance and keeps it when a later payload has none", async () => {
      const owner = await linkAthlete(42);
      const detailed = buildStravaActivity({
        id: "1",
        manual: false,
        external_id: "garmin_ping_1.fit",
        upload_id: "9007199254740993",
        device_name: "Garmin Forerunner 255",
      });

      await activities.upsertMany([toActivityRecord(detailed, owner.id)]);
      // The activity list carries no device name: a later sync must not blank it.
      await activities.upsertMany([toActivityRecord(buildStravaActivity({ id: "1", name: "Renamed" }), owner.id)]);

      expect((await activities.listByUser(owner.id))[0]).toMatchObject({
        name: "Renamed",
        manual: false,
        flagged: null,
        externalId: "garmin_ping_1.fit",
        uploadId: "9007199254740993",
        deviceName: "Garmin Forerunner 255",
      });
    });

    it("only deletes activities belonging to the given user", async () => {
      const owner = await linkAthlete(42);
      const other = await linkAthlete(7, "Grace");
      await activities.upsertMany([toActivityRecord(buildStravaActivity({ id: "1" }), owner.id)]);

      await activities.deleteForUser(other.id, "1");
      expect(await activities.listByUser(owner.id)).toHaveLength(1);

      await activities.deleteForUser(owner.id, "1");
      expect(await activities.listByUser(owner.id)).toHaveLength(0);
    });
  });

  it("deleting a user cascades to its Strava account and activities", async () => {
    const user = await linkAthlete(42);
    await activities.upsertMany([toActivityRecord(buildStravaActivity({ id: "1" }), user.id)]);

    await users.delete(user.id);

    expect(await accounts.findByAthleteId("42")).toBeUndefined();
    expect(await activities.listByUser(user.id)).toEqual([]);
  });

  describe("account summaries", () => {
    it("aggregates runs, distance and cities per account in one query", async () => {
      const ada = await linkAthlete(42, "Ada");
      const bob = await linkAthlete(43, "Bob");
      await activities.upsertMany([
        toActivityRecord(buildStravaActivity({ id: "1", distance: 5000, start_date: "2026-09-01T06:00:00Z" }), ada.id),
        toActivityRecord(buildStravaActivity({ id: "2", distance: 7000, start_date: "2026-09-03T06:00:00Z" }), ada.id),
      ]);
      await userCities.upsertMany(ada.id, [{ osmRelationId: 1, name: "Colombes" }]);

      const summaries = await accountSummaries.list();

      expect(summaries.map((summary) => summary.displayName)).toEqual(["Bob", "Ada"]);
      expect(await accountSummaries.find(ada.id)).toMatchObject({
        runCount: 2,
        distanceMeters: 12000,
        cityCount: 1,
        stravaConnected: true,
        visibility: "private",
        lastRunAt: new Date("2026-09-03T06:00:00Z"),
      });
      expect(await accountSummaries.find(bob.id)).toMatchObject({ runCount: 0, distanceMeters: 0, lastRunAt: null });
    });

    it("lists each account's runs dated after it joined, for the launch metrics", async () => {
      const ada = await linkAthlete(42, "Ada");
      await activities.upsertMany([
        // Imported history from before sign-up counts as a run, never as retention.
        toActivityRecord(buildStravaActivity({ id: "1", start_date: "2020-01-01T06:00:00Z" }), ada.id),
        toActivityRecord(buildStravaActivity({ id: "2", start_date: "2099-01-01T06:00:00Z" }), ada.id),
      ]);

      expect(await accountSummaries.launchCohort()).toEqual([
        { joinedAt: expect.any(Date), runCount: 2, runDatesSinceJoining: [new Date("2099-01-01T06:00:00Z")] },
      ]);
    });

    it("finds nothing for an unknown account", async () => {
      expect(await accountSummaries.find("00000000-0000-4000-8000-000000000000")).toBeUndefined();
    });
  });
});

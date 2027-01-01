import { beforeEach, describe, expect, it } from "vitest";

import type { CityCoverage } from "@/lib/coverage/street-coverage";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { UserCityRepository } from "@/server/repositories/user-city-repository";

import { createInMemoryConquestRepository } from "@tests/fakes/in-memory-conquest-repository";
import { createInMemoryCoverageRepository } from "@tests/fakes/in-memory-coverage-repository";
import { createInMemoryRepositories } from "@tests/fakes/in-memory-repositories";
import { createInMemoryRunnerStatsRepository } from "@tests/fakes/in-memory-runner-stats-repository";

import { CityNotOnProfileError, createConquestService } from "./conquest-service";

const NOW = new Date("2026-10-06T10:00:00Z");
const RENNES = 7;

function city(overrides: Partial<CityCoverage> = {}): CityCoverage {
  return {
    areaId: RENNES,
    name: "Rennes",
    status: "ready",
    coveredMeters: 1_000,
    strictCoveredMeters: 1_000,
    totalMeters: 10_000,
    bounds: null,
    ...overrides,
  };
}

describe("createConquestService", () => {
  const memory = () => {
    const repositories = createInMemoryRepositories();
    const coverageRows = new Map<string, CityCoverage[]>();
    const distances = new Map<string, number>();
    const season = new Map<string, number>();
    const newStreets = new Map<string, number>();
    const { coverage: coverageBase } = createInMemoryCoverageRepository(repositories.activityRows);
    const coverage: CoverageRepository = {
      ...coverageBase,
      async listCityCoverage(userId) {
        return coverageRows.get(userId) ?? [];
      },
      async listProfileCities(userId) {
        return (coverageRows.get(userId) ?? []).map((row) => ({ areaId: row.areaId, totalMeters: row.totalMeters }));
      },
      async findCityOnProfile(userId, areaId) {
        const row = (coverageRows.get(userId) ?? []).find((entry) => entry.areaId === areaId);
        return row ? { name: row.name, totalMeters: row.totalMeters } : null;
      },
      async sumActivityDistanceInArea(userId) {
        return distances.get(userId) ?? 0;
      },
      async listCityRankings(areaIds) {
        return [...coverageRows].flatMap(([userId, rows]) =>
          rows
            .filter((row) => areaIds.includes(row.areaId))
            .map((row) => ({ areaId: row.areaId, userId, coveredMeters: row.coveredMeters })),
        );
      },
      async listSeasonCoveredMeters() {
        return [...season.entries()].map(([userId, meters]) => ({ areaId: RENNES, userId, meters }));
      },
      async sumSeasonMeters(userId) {
        const newMeters = newStreets.get(userId) ?? 0;
        return { meters: newMeters + 1_000, newMeters };
      },
    };
    const citiesByUser = new Map<string, { osmRelationId: number; name: string }[]>();
    const userCities: UserCityRepository = {
      async upsertMany(userId, cities) {
        const current = citiesByUser.get(userId) ?? [];
        const merged = new Map(current.map((city) => [city.osmRelationId, city]));
        for (const city of cities) merged.set(city.osmRelationId, city);
        citiesByUser.set(userId, [...merged.values()]);
      },
      async listByUser(userId) {
        const stored = citiesByUser.get(userId);
        if (stored) return stored;
        return (coverageRows.get(userId) ?? []).map((entry) => ({
          osmRelationId: entry.areaId,
          name: entry.name,
        }));
      },
      async listGeocodeCells() {
        return new Set();
      },
      async markGeocodeCells() {},
    };
    const conquests = createInMemoryConquestRepository();
    const runnerStats = createInMemoryRunnerStatsRepository();
    const service = createConquestService({
      users: repositories.users,
      userCities,
      coverage,
      conquests,
      runnerStats,
      now: () => NOW,
      randomToken: () => "invite-token",
    });
    return { repositories, coverageRows, distances, season, newStreets, conquests, runnerStats, service };
  };

  let harness: ReturnType<typeof memory>;

  beforeEach(() => {
    harness = memory();
  });

  async function addUser(name: string, shareMeters = 1_000) {
    const user = await harness.repositories.accounts.createWithUser(
      { displayName: name, avatarUrl: null },
      {
        athleteId: String(harness.repositories.accountRows.size + 1),
        accessTokenEncrypted: "a",
        refreshTokenEncrypted: "r",
        tokenExpiresAt: NOW,
      },
    );
    harness.coverageRows.set(user.id, [city({ coveredMeters: shareMeters, strictCoveredMeters: shareMeters })]);
    harness.distances.set(user.id, shareMeters);
    return user;
  }

  async function addPublicUser(name: string, shareMeters?: number) {
    const user = await addUser(name, shareMeters);
    await harness.repositories.users.updateVisibility(user.id, "public");
    return user;
  }

  describe("runner stats and badges", () => {
    it("records unique street metres, explored communes, finished cities and this month's new streets", async () => {
      const ada = await addUser("Ada", 10_000);
      harness.coverageRows
        .get(ada.id)!
        .push(
          city({ areaId: 8, name: "Brest", coveredMeters: 2_000, strictCoveredMeters: 1_800, totalMeters: 90_000 }),
          city({ areaId: 9, name: "Vitré", coveredMeters: 400, strictCoveredMeters: 400, totalMeters: 30_000 }),
        );
      harness.newStreets.set(ada.id, 6_000);

      await harness.service.refreshForUser(ada.id);

      expect(harness.runnerStats.stats.get(ada.id)).toMatchObject({
        uniqueMeters: 12_400,
        communesExplored: 2,
        citiesCompleted: 1,
        seasonId: "2026-10",
        seasonMeters: 7_000,
        seasonNewMeters: 6_000,
      });
    });

    it("unlocks every badge reached, stamped at refresh time, once", async () => {
      const ada = await addUser("Ada", 10_000);
      harness.newStreets.set(ada.id, 6_000);

      const first = await harness.service.refreshForUser(ada.id);
      const second = await harness.service.refreshForUser(ada.id);

      expect(first.newBadges).toEqual([
        { id: "explorer:10", cityName: null },
        { id: "season:2026-10:5", cityName: null },
        { id: `conquest:${RENNES}`, cityName: expect.any(String) },
      ]);
      expect(second.newBadges).toEqual([]);
      expect(harness.runnerStats.badges.map((badge) => badge.badgeId)).toEqual([
        "explorer:10",
        "season:2026-10:5",
        `conquest:${RENNES}`,
      ]);
      expect(harness.runnerStats.badges.every((badge) => badge.unlockedAt === NOW)).toBe(true);
    });

    it("gives no Conquest badge to a city finished only with partial credit", async () => {
      const ada = await addUser("Ada");
      harness.coverageRows.set(ada.id, [city({ coveredMeters: 10_000, strictCoveredMeters: 9_000 })]);

      await harness.service.refreshForUser(ada.id);

      expect(harness.runnerStats.badges.map((badge) => badge.badgeId)).toEqual(["explorer:10"]);
    });
  });

  it("stamps a 100% city once and ignores later refresh", async () => {
    const ada = await addUser("Ada", 10_000);
    await harness.service.refreshForUser(ada.id);
    await harness.service.refreshForUser(ada.id);
    expect(harness.conquests.conquests).toHaveLength(1);
    expect(harness.conquests.conquests[0]).toMatchObject({
      userId: ada.id,
      areaId: RENNES,
      completionDistanceMeters: 10_000,
    });
  });

  it("reuses a live invite and opens the city when the inviter taps their own link", async () => {
    const ada = await addUser("Ada");
    const first = await harness.service.createInvite(ada.id, RENNES);
    const second = await harness.service.createInvite(ada.id, RENNES);
    expect(first.token).toBe("invite-token");
    expect(second.token).toBe(first.token);
    await expect(harness.service.acceptInvite(ada.id, first.token)).resolves.toEqual({ areaId: RENNES });
  });

  it("refuses to invite a city the runner does not have", async () => {
    const ada = await addUser("Ada");
    await expect(harness.service.createInvite(ada.id, 99)).rejects.toBeInstanceOf(CityNotOnProfileError);
  });

  it("makes two runners rivals and shows the private opponent only to them", async () => {
    const ada = await addUser("Ada", 3_000);
    const grace = await addUser("Grace", 10_000);
    harness.season.set(grace.id, 4_000);
    await harness.service.refreshForUser(grace.id);

    const { token } = await harness.service.createInvite(ada.id, RENNES);
    await harness.service.acceptInvite(grace.id, token);

    const adaBoard = await harness.service.getCityBoard(ada.id, RENNES);
    expect(adaBoard?.rivals).toEqual([expect.objectContaining({ userId: grace.id, displayName: "Grace", share: 1 })]);
    expect(adaBoard?.hall.founder?.displayName).toBe("Grace");
    expect(adaBoard?.you.isFounder).toBe(false);

    const stranger = await addUser("Stranger", 0);
    harness.coverageRows.set(stranger.id, [city({ coveredMeters: 0, strictCoveredMeters: 0 })]);
    const strangerBoard = await harness.service.getCityBoard(stranger.id, RENNES);
    expect(strangerBoard?.hall.founder).toBeNull();
    expect(JSON.stringify(strangerBoard)).not.toContain(grace.id);
    expect(strangerBoard?.hall.conquerors).toEqual([]);
  });

  it("cliques each new acceptor into the inviter's existing crew on that city", async () => {
    const ada = await addUser("Ada", 3_000);
    const grace = await addUser("Grace", 4_000);
    const bea = await addUser("Bea", 5_000);
    const { token } = await harness.service.createInvite(ada.id, RENNES);

    await harness.service.acceptInvite(grace.id, token);
    await harness.service.acceptInvite(bea.id, token);

    const graceBoard = await harness.service.getCityBoard(grace.id, RENNES);
    const beaBoard = await harness.service.getCityBoard(bea.id, RENNES);
    const adaBoard = await harness.service.getCityBoard(ada.id, RENNES);

    expect(graceBoard?.rivals.map((rival) => rival.userId).sort()).toEqual([ada.id, bea.id].sort());
    expect(beaBoard?.rivals.map((rival) => rival.userId).sort()).toEqual([ada.id, grace.id].sort());
    expect(adaBoard?.rivals.map((rival) => rival.userId).sort()).toEqual([bea.id, grace.id].sort());
  });

  it("previews coverage and vacant titles without naming holders", async () => {
    const ada = await addUser("Ada", 3_000);
    const { token } = await harness.service.createInvite(ada.id, RENNES);
    await expect(harness.service.previewInvite(token)).resolves.toEqual({
      areaId: RENNES,
      cityName: "Rennes",
      inviterName: "Ada",
      inviterShare: 0.3,
      founderOpen: true,
      conquerorOpen: true,
      keeperOpen: true,
    });

    const grace = await addPublicUser("Grace", 10_000);
    harness.season.set(grace.id, 4_000);
    await harness.service.refreshForUser(grace.id);

    await expect(harness.service.previewInvite(token)).resolves.toMatchObject({
      inviterShare: 0.3,
      founderOpen: false,
      conquerorOpen: false,
      keeperOpen: false,
    });
  });

  describe("getPublicCityBoard", () => {
    it("ranks public profiles only, without runners who opted out", async () => {
      const ada = await addUser("Ada", 3_000);
      const grace = await addUser("Grace", 10_000);
      const bea = await addPublicUser("Bea", 9_000);
      await harness.repositories.users.updateVisibility(grace.id, "public");
      await harness.repositories.users.updateRankingPreferences(bea.id, { appearInRankings: false });
      await harness.service.refreshForUser(grace.id);

      const board = await harness.service.getPublicCityBoard(RENNES, 10_000, 10);

      expect(board).toEqual({
        total: 1,
        entries: [{ rank: 1, share: 1, displayName: "Grace" }],
        founder: { displayName: "Grace" },
        conqueror: { displayName: "Grace" },
        keeper: null,
      });
      const payload = JSON.stringify(board);
      for (const hidden of ["Ada", "Bea", ada.id, bea.id, grace.id]) expect(payload).not.toContain(hidden);
    });

    it("gives no title to an anonymous runner", async () => {
      const ada = await addUser("Ada", 10_000);
      await harness.service.refreshForUser(ada.id);

      const board = await harness.service.getPublicCityBoard(RENNES, 10_000, 10);

      expect(board).toMatchObject({ total: 0, founder: null, conqueror: null });
      expect(JSON.stringify(board)).not.toContain("Ada");
    });
  });

  describe("getCityRanking", () => {
    it("leaves anonymous runners out, but for the viewer at the place they would hold", async () => {
      const ada = await addUser("Ada", 3_000);
      const grace = await addUser("Grace", 5_000);
      const bea = await addUser("Bea", 9_000);
      await harness.repositories.users.updateVisibility(grace.id, "public");

      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 50);

      expect(ranking?.total).toBe(2);
      expect(ranking?.entries.map(({ rank, displayName, isYou }) => ({ rank, displayName, isYou }))).toEqual([
        { rank: 1, displayName: "Grace", isYou: false },
        { rank: 2, displayName: "Ada", isYou: true },
      ]);
      const payload = JSON.stringify(ranking);
      expect(payload).not.toContain("Bea");
      expect(payload).not.toContain(bea.id);

      const hers = await harness.service.getCityRanking(grace.id, RENNES, 50);
      expect(hers).toMatchObject({ total: 1, you: { rank: 1 } });
      expect(JSON.stringify(hers)).not.toContain(ada.id);
    });

    it("names a private rival and keeps the viewer's real rank past the limit", async () => {
      const ada = await addUser("Ada", 1_000);
      const grace = await addUser("Grace", 5_000);
      await addPublicUser("Bea", 9_000);
      const { token } = await harness.service.createInvite(grace.id, RENNES);
      await harness.service.acceptInvite(ada.id, token);

      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 2);

      expect(ranking?.entries.map((entry) => entry.displayName)).toEqual(["Bea", "Grace"]);
      expect(ranking?.you).toMatchObject({ rank: 3, displayName: "Ada", isYou: true });
    });

    it("shows the badge worn by a runner on the board", async () => {
      const ada = await addUser("Ada", 3_000);
      const grace = await addUser("Grace", 5_000);
      const bea = await addUser("Bea", 9_000);
      await harness.repositories.users.updateVisibility(grace.id, "public");
      for (const user of [grace, bea]) {
        await harness.runnerStats.insertBadgesIfAbsent(user.id, ["explorer:10"], new Date());
        await harness.runnerStats.wearBadge(user.id, "explorer:10");
      }

      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 50);

      expect(ranking?.entries.map((entry) => entry.wornBadge?.id ?? null)).toEqual(["explorer:10", null]);
    });

    it("refuses a city that is not on the viewer's profile", async () => {
      const ada = await addUser("Ada");
      await expect(harness.service.getCityRanking(ada.id, 99, 50)).resolves.toBeNull();
    });
  });

  describe("ranking opt-out", () => {
    const hide = (userId: string) =>
      harness.repositories.users.updateRankingPreferences(userId, { appearInRankings: false });

    it("leaves an opted-out runner out of everyone's ranking and ranks the rest without them", async () => {
      const ada = await addUser("Ada", 3_000);
      const grace = await addPublicUser("Grace", 5_000);
      await addPublicUser("Bea", 9_000);
      await hide(grace.id);

      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 50);

      expect(ranking?.total).toBe(2);
      expect(ranking?.you).toMatchObject({ rank: 2, isYou: true });
      expect(JSON.stringify(ranking)).not.toContain("Grace");
      await expect(harness.service.getCityRanks(ada.id)).resolves.toEqual({
        cities: [{ areaId: RENNES, rank: 2, total: 2, season: null }],
      });
    });

    it("shows an opted-out viewer the others but no place of their own", async () => {
      const ada = await addUser("Ada", 9_000);
      await addPublicUser("Grace", 5_000);
      await hide(ada.id);

      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 50);

      expect(ranking?.you).toBeNull();
      expect(ranking?.total).toBe(1);
      expect(ranking?.entries.map((entry) => ({ rank: entry.rank, isYou: entry.isYou }))).toEqual([
        { rank: 1, isYou: false },
      ]);
      await expect(harness.service.getCityRanks(ada.id)).resolves.toEqual({ cities: [] });
      await expect(harness.service.previewScore(ada.id, RENNES)).resolves.toBeNull();
    });

    it("takes titles away while opted out and gives them back on return, keeping the conquest", async () => {
      const ada = await addUser("Ada", 10_000);
      const grace = await addUser("Grace", 10_000);
      await harness.service.refreshForUser(ada.id);
      await harness.service.refreshForUser(grace.id);
      harness.season.set(ada.id, 4_000);
      harness.season.set(grace.id, 1_000);
      await harness.repositories.users.updateVisibility(grace.id, "public");
      await hide(ada.id);

      const hidden = await harness.service.getCityBoard(ada.id, RENNES);
      expect(hidden?.you).toMatchObject({ isFounder: false, isKeeper: false, coveredMeters: 10_000 });
      expect(hidden?.you.completedAt).not.toBeNull();
      expect(hidden?.hall.founder?.userId).toBe(grace.id);
      expect(hidden?.hall.keeper?.userId).toBe(grace.id);
      expect(hidden?.hall.conquerors.map((runner) => runner.userId)).toEqual([grace.id]);

      await harness.repositories.users.updateRankingPreferences(ada.id, { appearInRankings: true });
      const back = await harness.service.getCityBoard(ada.id, RENNES);
      expect(back?.you).toMatchObject({ isFounder: true, isKeeper: true });
    });
  });

  describe("rivals-only ranking", () => {
    it("ranks only the viewer and their rivals on that city", async () => {
      const ada = await addUser("Ada", 1_000);
      const grace = await addUser("Grace", 5_000);
      await addUser("Bea", 9_000);
      const { token } = await harness.service.createInvite(grace.id, RENNES);
      await harness.service.acceptInvite(ada.id, token);

      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 50, "rivals");

      expect(ranking?.scope).toBe("rivals");
      expect(ranking?.total).toBe(2);
      expect(ranking?.entries.map((entry) => entry.displayName)).toEqual(["Grace", "Ada"]);
    });
  });

  describe("previewScore", () => {
    it("gives the runner's rank and share, naming them only while their profile is public", async () => {
      const ada = await addUser("Ada", 3_000);
      await addPublicUser("Grace", 5_000);

      await expect(harness.service.previewScore(ada.id, RENNES)).resolves.toEqual({
        areaId: RENNES,
        cityName: "Rennes",
        runnerName: null,
        rank: 2,
        total: 2,
        share: 0.3,
      });

      await harness.repositories.users.updateVisibility(ada.id, "public");
      await expect(harness.service.previewScore(ada.id, RENNES)).resolves.toMatchObject({ runnerName: "Ada" });
    });

    it("has nothing to show for a city the runner does not have", async () => {
      const ada = await addUser("Ada");
      await expect(harness.service.previewScore(ada.id, 99)).resolves.toBeNull();
    });
  });

  it("ranks a city on this month's streets, whoever leads since the first run (ADR 0101)", async () => {
    const ada = await addPublicUser("Ada", 9_000);
    const grace = await addPublicUser("Grace", 3_000);
    harness.season.set(ada.id, 500);
    harness.season.set(grace.id, 2_000);

    const month = await harness.service.getCityRanking(ada.id, RENNES, 50, "everyone", "season");
    expect(month).toMatchObject({ board: "season", total: 2, you: { rank: 2, meters: 500, share: 0.05 } });
    expect((await harness.service.getCityRanking(ada.id, RENNES, 50))?.you).toMatchObject({ rank: 1, meters: 9_000 });
    expect((await harness.service.getCityRanks(ada.id)).cities).toEqual([
      { areaId: RENNES, rank: 1, total: 2, season: { rank: 2, total: 2 } },
    ]);
  });

  it("lists who came first each month, without anonymous runners or those who left the rankings", async () => {
    const ada = await addUser("Ada");
    const grace = await addUser("Grace");
    const bea = await addUser("Bea");
    const cleo = await addPublicUser("Cleo");
    await harness.repositories.users.updateRankingPreferences(bea.id, { appearInRankings: false });
    harness.conquests.cityChampions.push(
      { areaId: RENNES, seasonId: "2026-09", userId: ada.id, meters: 4_000 },
      { areaId: RENNES, seasonId: "2026-08", userId: grace.id, meters: 3_000 },
      { areaId: RENNES, seasonId: "2026-07", userId: bea.id, meters: 9_000 },
      { areaId: RENNES, seasonId: "2026-06", userId: cleo.id, meters: 2_000 },
    );

    expect((await harness.service.getCityBoard(ada.id, RENNES))?.hall.champions).toEqual([
      { seasonId: "2026-09", meters: 4_000, isYou: true, displayName: "Ada" },
      { seasonId: "2026-06", meters: 2_000, isYou: false, displayName: "Cleo" },
    ]);
  });

  describe("getCityRanks", () => {
    it("gives the viewer's rank in every city at once, out of the runners there", async () => {
      const ada = await addUser("Ada", 3_000);
      await addPublicUser("Grace", 5_000);
      harness.coverageRows.set(ada.id, [
        ...(harness.coverageRows.get(ada.id) ?? []),
        city({ areaId: 8, name: "Brest", coveredMeters: 0 }),
      ]);

      const { cities } = await harness.service.getCityRanks(ada.id);

      expect(cities).toEqual([
        { areaId: RENNES, rank: 2, total: 2, season: null },
        // Nothing run there yet, by anyone: nobody is ranked.
        { areaId: 8, rank: 1, total: 0, season: null },
      ]);
    });

    it("matches the full ranking of each city", async () => {
      const ada = await addUser("Ada", 1_000);
      await addPublicUser("Grace", 5_000);
      await addPublicUser("Bea", 9_000);

      const { cities } = await harness.service.getCityRanks(ada.id);
      const ranking = await harness.service.getCityRanking(ada.id, RENNES, 50);

      expect(cities).toEqual([{ areaId: RENNES, rank: ranking!.you!.rank, total: ranking!.total, season: null }]);
    });
  });
});

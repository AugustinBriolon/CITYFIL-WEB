import { beforeEach, describe, expect, it } from "vitest";

import type { CoverageRepository } from "@/server/repositories/coverage-repository";

import { createInMemoryConquestRepository } from "@tests/fakes/in-memory-conquest-repository";
import { createInMemoryCoverageRepository } from "@tests/fakes/in-memory-coverage-repository";
import { createInMemoryRepositories } from "@tests/fakes/in-memory-repositories";
import { createInMemoryRunnerStatsRepository } from "@tests/fakes/in-memory-runner-stats-repository";

import { createRunnerBoardService } from "./runner-board-service";

const NOW = new Date("2026-12-10T10:00:00Z");
const RENNES = 7;

function setup(clock: { now: Date } = { now: NOW }) {
  /** Distinct streets per runner for the month being frozen, as coverage would compute them. */
  const monthMeters = new Map<string, number>();
  const repositories = createInMemoryRepositories();
  const conquests = createInMemoryConquestRepository();
  const runnerStats = createInMemoryRunnerStatsRepository();
  const { coverage: base } = createInMemoryCoverageRepository(repositories.activityRows);
  /** Distinct streets in Rennes this month. */
  const inRennes = new Map<string, number>();
  const matching = { pending: false };
  const coverage: CoverageRepository = {
    ...base,
    async hasPendingMatch() {
      return matching.pending;
    },
    async listSeasonCoveredMeters(areaIds) {
      return areaIds.includes(RENNES)
        ? [...inRennes].map(([userId, meters]) => ({ areaId: RENNES, userId, meters }))
        : [];
    },
    async listProfileCities() {
      return [{ areaId: RENNES, totalMeters: 180_000 }];
    },
    async findCityOnProfile(_userId, areaId) {
      return areaId === RENNES ? { name: "Rennes", totalMeters: 180_000 } : null;
    },
    async listSeasonMeters() {
      return [...monthMeters].map(([userId, meters]) => ({ userId, meters }));
    },
  };
  const service = createRunnerBoardService({
    users: repositories.users,
    conquests,
    coverage,
    runnerStats,
    now: () => clock.now,
  });

  async function runner(
    name: string,
    uniqueKm: number,
    options: { public?: boolean; seasonKm?: number; newKm?: number; noStats?: boolean } = {},
  ) {
    const user = await repositories.accounts.createWithUser(
      { displayName: name, avatarUrl: null },
      {
        athleteId: String(repositories.accountRows.size + 1),
        accessTokenEncrypted: "a",
        refreshTokenEncrypted: "r",
        tokenExpiresAt: NOW,
      },
    );
    if (options.public) await repositories.users.updateVisibility(user.id, "public");
    if (options.noStats) return user;
    await runnerStats.upsertStats({
      userId: user.id,
      uniqueMeters: uniqueKm * 1_000,
      communesExplored: 3,
      citiesCompleted: 0,
      seasonId: "2026-12",
      seasonMeters: (options.seasonKm ?? 0) * 1_000,
      seasonNewMeters: (options.newKm ?? 0) * 1_000,
    });
    return user;
  }

  return { repositories, conquests, runnerStats, service, runner, monthMeters, inRennes, matching };
}

describe("createRunnerBoardService", () => {
  let world: ReturnType<typeof setup>;

  beforeEach(() => {
    world = setup();
  });

  describe("getBoard", () => {
    it("ranks public profiles, rivals and the viewer on unique street km, without anonymous runners", async () => {
      const ada = await world.runner("Ada", 60);
      const pub = await world.runner("Grace", 480, { public: true });
      await world.runner("Hidden Hopper", 270);
      const rival = await world.runner("Rival", 200);
      await world.conquests.insertRivalry(RENNES, ada.id, rival.id);

      const board = await world.service.getBoard(ada.id, "alltime", "everyone", 50);

      expect(board.entries).toEqual([
        {
          rank: 1,
          meters: 480_000,
          isYou: false,
          profileId: pub.id,
          displayName: "Grace",
          avatarUrl: null,
          wornBadge: null,
        },
        {
          rank: 2,
          meters: 200_000,
          isYou: false,
          profileId: rival.id,
          displayName: "Rival",
          avatarUrl: null,
          wornBadge: null,
        },
        {
          rank: 3,
          meters: 60_000,
          isYou: true,
          profileId: ada.id,
          displayName: "Ada",
          avatarUrl: null,
          wornBadge: null,
        },
      ]);
      expect(board.you).toMatchObject({ rank: 3, isYou: true });
      expect(board.total).toBe(3);
      expect(JSON.stringify(board)).not.toContain("Hidden Hopper");

      const graces = await world.service.getBoard(pub.id, "alltime", "everyone", 50);
      expect(graces.entries.map((entry) => entry.displayName)).toEqual(["Grace"]);
    });

    it("shows the badge worn by runners the viewer may open, never a private one's", async () => {
      const ada = await world.runner("Ada", 60);
      const grace = await world.runner("Grace", 480, { public: true });
      const hopper = await world.runner("Hopper", 270);
      for (const user of [ada, grace, hopper]) {
        await world.runnerStats.insertBadgesIfAbsent(user.id, [`conquest:${RENNES}`], NOW);
        await world.runnerStats.wearBadge(user.id, `conquest:${RENNES}`);
      }

      const board = await world.service.getBoard(ada.id, "alltime", "everyone", 50);

      expect(board.entries.map((entry) => entry.wornBadge?.cityName ?? null)).toEqual(["Rennes", "Rennes"]);
      expect(board.entries[0]?.wornBadge).toMatchObject({ id: `conquest:${RENNES}`, family: "conquest", tierCount: 4 });
      expect((await world.service.getProfile(ada.id, grace.id))?.wornBadgeId).toBe(`conquest:${RENNES}`);
    });

    it("ranks the month on its own streets, says how many were new, and leaves out a row from an earlier month", async () => {
      const ada = await world.runner("Ada", 60, { public: true, seasonKm: 4, newKm: 1 });
      const grace = await world.runner("Grace", 480, { seasonKm: 9 });
      world.runnerStats.stats.set(grace.id, { ...world.runnerStats.stats.get(grace.id)!, seasonId: "2026-11" });

      const board = await world.service.getBoard(ada.id, "season", "everyone", 50);

      expect(board.seasonId).toBe("2026-12");
      expect(board.entries.map((entry) => [entry.isYou, entry.meters])).toEqual([[true, 4_000]]);
      expect(board).toMatchObject({ total: 1, yourNewMeters: 1_000 });
      expect((await world.service.getBoard(grace.id, "season", "everyone", 50)).you).toMatchObject({
        rank: 2,
        meters: 0,
      });
      expect((await world.service.getBoard(ada.id, "alltime", "everyone", 50)).yourNewMeters).toBeNull();
    });

    it("keeps an opted-out runner off everyone's board, and gives an opted-out viewer no place", async () => {
      const ada = await world.runner("Ada", 60, { public: true });
      const grace = await world.runner("Grace", 480, { public: true });
      await world.repositories.users.updateRankingPreferences(grace.id, { appearInRankings: false });

      expect((await world.service.getBoard(ada.id, "alltime", "everyone", 50)).entries).toHaveLength(1);
      const hers = await world.service.getBoard(grace.id, "alltime", "everyone", 50);
      expect(hers.you).toBeNull();
      expect(hers.entries.map((entry) => entry.meters)).toEqual([60_000]);
    });

    it.each(["held", "excluded"] as const)(
      "keeps a runner an admin %s off everyone's board, their figures untouched",
      async (status) => {
        const ada = await world.runner("Ada", 60, { public: true });
        const cheat = await world.runner("Cheat", 4_800, { public: true });
        await world.repositories.users.updateRankingStatus(cheat.id, status, new Date());

        const board = await world.service.getBoard(ada.id, "alltime", "everyone", 50);

        expect(board.entries.map((entry) => [entry.isYou, entry.rank])).toEqual([[true, 1]]);
        expect(world.runnerStats.stats.get(cheat.id)?.uniqueMeters).toBe(4_800_000);
      },
    );

    it("puts a released runner back on the board", async () => {
      const ada = await world.runner("Ada", 60);
      const grace = await world.runner("Grace", 480, { public: true });
      await world.repositories.users.updateRankingStatus(grace.id, "held", new Date());
      await world.repositories.users.updateRankingStatus(grace.id, "ranked", new Date());

      const board = await world.service.getBoard(ada.id, "alltime", "everyone", 50);

      expect(board.entries.map((entry) => entry.meters)).toEqual([480_000, 60_000]);
    });

    it("ranks only the viewer and their rivals, from any city, with scope rivals", async () => {
      const ada = await world.runner("Ada", 60);
      const rival = await world.runner("Rival", 200);
      await world.runner("Stranger", 480, { public: true });
      await world.conquests.insertRivalry(99, rival.id, ada.id);

      const board = await world.service.getBoard(ada.id, "alltime", "rivals", 50);

      expect(board.entries.map((entry) => entry.displayName)).toEqual(["Rival", "Ada"]);
    });
  });

  describe("past months", () => {
    // Accounts are created at the real clock's time: a February 2027 "now" makes January 2027 a month they were in.
    const clock = { now: new Date("2027-02-03T10:00:00Z") };

    beforeEach(() => {
      clock.now = new Date("2027-02-03T10:00:00Z");
      world = setup(clock);
    });

    const january = async (viewerId: string) => world.service.getBoard(viewerId, "season", "everyone", 50, "2027-01");

    it("counts runs synced late until the 8th, then never changes and names the champions once", async () => {
      const ada = await world.runner("Ada", 60);
      const grace = await world.runner("Grace", 480, { public: true });
      world.monthMeters.set(ada.id, 7_000).set(grace.id, 12_000);

      await world.service.freezeSeason("2027-01");
      expect(await january(ada.id)).toMatchObject({
        seasons: ["2027-02", "2027-01"],
        finalAt: "2027-02-08T12:00:00.000Z",
        you: { rank: 2, meters: 7_000 },
      });
      expect(world.conquests.recordedSeasons).toEqual([]);

      world.monthMeters.set(ada.id, 15_000);
      clock.now = new Date("2027-02-08T12:05:00Z");
      await world.service.freezeSeason("2027-01");
      expect(await january(ada.id)).toMatchObject({ finalAt: null, you: { rank: 1, meters: 15_000 } });

      world.monthMeters.set(ada.id, 99_000);
      expect(await world.service.freezeSeason("2027-01")).toBe(0);
      expect((await january(ada.id)).you?.meters).toBe(15_000);
      expect(world.conquests.recordedSeasons).toEqual(["2027-01"]);
    });

    it("waits for runs still being matched before the month is final, a day at most", async () => {
      const ada = await world.runner("Ada", 60);
      world.monthMeters.set(ada.id, 7_000);
      world.matching.pending = true;

      clock.now = new Date("2027-02-08T12:05:00Z");
      expect(await world.service.freezeSeason("2027-01")).toBe(0);
      expect(world.conquests.recordedSeasons).toEqual([]);

      clock.now = new Date("2027-02-09T12:05:00Z");
      expect(await world.service.freezeSeason("2027-01")).toBe(1);
      expect((await january(ada.id)).finalAt).toBeNull();
    });

    it("computes nothing when a month is read", async () => {
      const ada = await world.runner("Ada", 60);
      world.monthMeters.set(ada.id, 7_000);

      expect((await world.service.getBoard(ada.id, "season", "everyone", 50)).seasons).toEqual(["2027-02"]);
      expect(world.runnerStats.seasonResults).toEqual([]);
    });

    it("keeps a runner who has since left the rankings out of a past month too", async () => {
      const ada = await world.runner("Ada", 60);
      const grace = await world.runner("Grace", 480, { public: true });
      world.monthMeters.set(ada.id, 7_000).set(grace.id, 12_000);
      await world.service.freezeSeason("2027-01");
      await world.repositories.users.updateRankingPreferences(grace.id, { appearInRankings: false });

      expect((await january(ada.id)).entries.map((entry) => entry.meters)).toEqual([7_000]);
    });

    it("never freezes the live month, a month to come or a malformed id", async () => {
      await world.runner("Ada", 60);

      expect(await world.service.freezeSeason("2027-02")).toBe(0);
      expect(await world.service.freezeSeason("2027-03")).toBe(0);
      expect(await world.service.freezeSeason("january")).toBe(0);
      expect(world.runnerStats.seasonResults).toEqual([]);
    });

    it("answers the live month when asked for it, or for one that is not a past month", async () => {
      const ada = await world.runner("Ada", 60, { seasonKm: 4 });
      world.runnerStats.stats.set(ada.id, { ...world.runnerStats.stats.get(ada.id)!, seasonId: "2027-02" });

      const board = await world.service.getBoard(ada.id, "season", "everyone", 50, "2027-02");

      expect(board.seasonId).toBe("2027-02");
      expect(board.you).toMatchObject({ meters: 4_000 });
    });
  });

  describe("getProfile", () => {
    it("opens a public runner's stats, ranks, badges and titles", async () => {
      const ada = await world.runner("Ada", 60);
      const grace = await world.runner("Grace", 480, { public: true, seasonKm: 12, newKm: 9 });
      await world.runnerStats.insertBadgesIfAbsent(
        grace.id,
        ["explorer:250", `conquest:${RENNES}`, "season:2026-12:5"],
        NOW,
      );
      await world.conquests.insertConquestIfAbsent({
        userId: grace.id,
        areaId: RENNES,
        completedAt: NOW,
        completionDistanceMeters: 200_000,
      });

      const profile = await world.service.getProfile(ada.id, grace.id);

      expect(profile).toMatchObject({
        profileId: grace.id,
        isYou: false,
        isPublic: true,
        displayName: "Grace",
        stats: { uniqueMeters: 480_000, seasonId: "2026-12", seasonMeters: 12_000, seasonNewMeters: 9_000 },
        ranks: { season: { rank: 1, total: 1 }, alltime: { rank: 1, total: 2 } },
        nextBadges: [
          { family: "explorer", tier: 5, tierCount: 8, threshold: 500, value: 480 },
          { family: "season", tier: 1, tierCount: 3, threshold: 15, value: 9 },
          { family: "communes", tier: 0, tierCount: 5, threshold: 5, value: 3 },
        ],
        titles: [
          { areaId: RENNES, cityName: "Rennes", title: "founder" },
          { areaId: RENNES, cityName: "Rennes", title: "conqueror" },
        ],
      });
      expect(profile!.badges).toEqual([
        expect.objectContaining({ id: "explorer:250", family: "explorer", tier: 4, tierCount: 8, areaId: null }),
        expect.objectContaining({
          id: `conquest:${RENNES}`,
          family: "conquest",
          tier: 2,
          tierCount: 4,
          cityName: "Rennes",
        }),
        expect.objectContaining({ id: "season:2026-12:5", family: "season", tier: 0, seasonId: "2026-12" }),
      ]);
    });

    it("makes a runner Keeper of a city they never finished", async () => {
      const ada = await world.runner("Ada", 60, { public: true });
      const grace = await world.runner("Grace", 480);
      world.inRennes.set(ada.id, 6_000).set(grace.id, 5_000);

      expect((await world.service.getProfile(ada.id, ada.id))?.titles).toEqual([
        { areaId: RENNES, cityName: "Rennes", title: "keeper" },
      ]);
      expect((await world.service.getProfile(grace.id, grace.id))?.titles).toEqual([]);
    });

    it("shows a runner with no stats yet the first tier of each family", async () => {
      const newcomer = await world.runner("Newcomer", 0, { noStats: true });

      const profile = await world.service.getProfile(newcomer.id, newcomer.id);

      expect(profile).toMatchObject({ isYou: true, stats: null, badges: [] });
      expect(profile!.nextBadges).toEqual([
        { family: "explorer", tier: 0, tierCount: 8, threshold: expect.any(Number), value: 0 },
        { family: "season", tier: 0, tierCount: 3, threshold: expect.any(Number), value: 0 },
        { family: "communes", tier: 0, tierCount: 5, threshold: 5, value: 0 },
      ]);
    });

    it("answers null alike for a private stranger and for a runner who does not exist", async () => {
      const ada = await world.runner("Ada", 60);
      const hopper = await world.runner("Hopper", 270);

      expect(await world.service.getProfile(ada.id, hopper.id)).toBeNull();
      expect(await world.service.getProfile(ada.id, "00000000-0000-4000-8000-000000000000")).toBeNull();
    });

    it("opens a private rival, and one's own private profile, offering to go public", async () => {
      const ada = await world.runner("Ada", 60);
      const rival = await world.runner("Rival", 200);
      await world.conquests.insertRivalry(RENNES, ada.id, rival.id);

      expect(await world.service.getProfile(ada.id, rival.id)).toMatchObject({ displayName: "Rival" });
      expect(await world.service.getProfile(ada.id, ada.id)).toMatchObject({ isYou: true, isPublic: false });
    });

    it("hides an opted-out runner from others; they still see their own profile, without ranks", async () => {
      const ada = await world.runner("Ada", 60);
      const grace = await world.runner("Grace", 480, { public: true });
      await world.repositories.users.updateRankingPreferences(grace.id, { appearInRankings: false });

      expect(await world.service.getProfile(ada.id, grace.id)).toBeNull();
      expect(await world.service.getProfile(grace.id, grace.id)).toMatchObject({ isYou: true, ranks: null });
    });
  });
});

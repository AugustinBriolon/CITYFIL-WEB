import { nextBadges, type NextBadge } from "@/lib/conquest/badges";
import { finalFrom, keeperSeason, pickCityTitles, seasonOf } from "@/lib/conquest/city-titles";
import {
  rankByMeters,
  rankRunnersByMeters,
  type RankedRunnerMeters,
  type RunnerMeters,
} from "@/lib/conquest/runner-score";
import {
  canSeeRunner,
  DEFAULT_PROFILE_VISIBILITY,
  parseProfileVisibility,
  hiddenFrom,
  withoutHidden,
  type RankingScope,
} from "@/lib/conquest/visibility";
import type { RunnerStats, User } from "@/server/db/schema";
import type { ConquestRepository } from "@/server/repositories/conquest-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import type { UserRepository } from "@/server/repositories/user-repository";
import { toProfileBadge, wornBadges, type ProfileBadge } from "@/server/conquest/profile-badge";

const DAY_MS = 24 * 60 * 60 * 1000;

export type Board = "season" | "alltime";

/**
 * One line of the global board. `profileId` is set only when the viewer may open that profile; otherwise the line
 * carries no name, avatar or id, so a private runner cannot be traced back (ADR 0044).
 */
export type BoardEntry = {
  rank: number;
  meters: number;
  isYou: boolean;
  profileId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  /** The badge on their photo, for a runner the viewer may open. */
  wornBadge: ProfileBadge | null;
};

export type RunnerBoard = {
  board: Board;
  scope: RankingScope;
  seasonId: string;
  /** Months the season board can be asked for, latest first: the live one, then the frozen ones. */
  seasons: string[];
  /** Latest refresh among the ranked runners (when the month was frozen, for a past one); null before any. */
  updatedAt: string | null;
  /** On a past month still taking runs synced late, when it becomes final; null on every other board. */
  finalAt: string | null;
  total: number;
  entries: BoardEntry[];
  /** Null when the viewer opted out of rankings. At 0 m, one place past the last: not ranked, not in `total`. */
  you: BoardEntry | null;
  /** Of the viewer's metres on the live month, those on streets they had never run; null on the other boards. */
  yourNewMeters: number | null;
};

export type ProfileTitle = { areaId: number; cityName: string; title: "founder" | "conqueror" | "keeper" };

export type RunnerProfile = {
  profileId: string;
  isYou: boolean;
  isPublic: boolean;
  displayName: string;
  avatarUrl: string | null;
  stats: {
    uniqueMeters: number;
    communesExplored: number;
    citiesCompleted: number;
    seasonId: string;
    seasonMeters: number;
    /** Of `seasonMeters`, those never run before that month: what the month's badges count. */
    seasonNewMeters: number;
    updatedAt: string;
  } | null;
  /** Null for a runner who opted out of rankings. */
  ranks: { season: { rank: number; total: number }; alltime: { rank: number; total: number } } | null;
  titles: ProfileTitle[];
  badges: ProfileBadge[];
  /** The one of `badges` they wear on their photo. */
  wornBadgeId: string | null;
  /** The next tier of each tiered family, for progress; empty before the runner's first refresh. */
  nextBadges: NextBadge[];
};

export type RunnerBoardService = {
  /** `seasonId` asks the season board for a past month, read as it was frozen; the live month when omitted. */
  getBoard: (
    viewerId: string,
    board: Board,
    scope: RankingScope,
    limit: number,
    seasonId?: string,
  ) => Promise<RunnerBoard>;
  /**
   * Writes a finished month from coverage: every runner then, with the distinct streets they ran that month. Written
   * again at each call, so that runs synced late count, until `finalFrom`; the first call from then on also records who
   * came first in each city and neighbourhood, and is the last to change anything. The live month and a malformed id
   * are left alone. Returns the rows written.
   */
  freezeSeason: (seasonId: string) => Promise<number>;
  /** Null when the runner does not exist or the viewer may not see them: the same answer, so ids cannot be probed. */
  getProfile: (viewerId: string, profileId: string) => Promise<RunnerProfile | null>;
};

type Dependencies = {
  users: UserRepository;
  conquests: ConquestRepository;
  coverage: CoverageRepository;
  runnerStats: RunnerStatsRepository;
  now?: () => Date;
};

/** A row from an earlier month has no metres in this one. */
function metersOn(board: Board, row: RunnerStats, seasonId: string): number {
  if (board === "alltime") return row.uniqueMeters;
  return row.seasonId === seasonId ? row.seasonMeters : 0;
}

function newMetersIn(seasonId: string, row: RunnerStats): number {
  return row.seasonId === seasonId ? row.seasonNewMeters : 0;
}

function canOpen(viewerId: string, target: User, rivalIds: ReadonlySet<string>): boolean {
  const visibility = parseProfileVisibility(target.profileVisibility) ?? DEFAULT_PROFILE_VISIBILITY;
  return canSeeRunner({ viewerId, targetId: target.id, rivalIds, visibility });
}

export function createRunnerBoardService({
  users,
  conquests,
  coverage,
  runnerStats,
  now = () => new Date(),
}: Dependencies): RunnerBoardService {
  /** Runners still in rankings, with their metres on that board. */
  async function rankedField(board: Board, seasonId: string, hidden: ReadonlySet<string>) {
    const visible = withoutHidden(await runnerStats.listStats(), hidden);
    const field: RunnerMeters[] = visible.map((row) => ({
      userId: row.userId,
      meters: metersOn(board, row, seasonId),
    }));
    return {
      rows: visible,
      field,
      newMeters: new Map(visible.map((row) => [row.userId, newMetersIn(seasonId, row)])),
    };
  }

  async function freezeSeason(seasonId: string): Promise<number> {
    const season = seasonOf(seasonId);
    const at = now();
    if (!season || season.end > at) return 0;
    const [kept] = await runnerStats.listSeasonResults(seasonId);
    if (kept && kept.frozenAt >= finalFrom(season)) return 0;
    if (at >= finalFrom(season)) {
      // Runs received but not matched yet count too: the next freeze closes the month. A day later it closes anyway.
      if (at.getTime() < finalFrom(season).getTime() + DAY_MS && (await coverage.hasPendingMatch())) return 0;
      // Before the results: those are what marks the month as final, so a freeze cut short is done again.
      await conquests.recordSeasonChampions(season, hiddenFrom(await users.listRankingAbsences()));
    }
    const earned = await coverage.listSeasonMeters(season.start, season.end);
    const accounts = new Map((await users.findByIds(earned.map((row) => row.userId))).map((user) => [user.id, user]));
    // Runners who joined after the month closed were not on its board.
    const rows = earned.filter((row) => (accounts.get(row.userId)?.createdAt ?? season.end) < season.end);
    await runnerStats.replaceSeasonResults(seasonId, rows, at);
    return rows.length;
  }

  /** A past month as it was frozen, for runners still in rankings. Empty when that month was never frozen. */
  async function frozenField(seasonId: string, hidden: ReadonlySet<string>) {
    const rows = withoutHidden(await runnerStats.listSeasonResults(seasonId), hidden).map((row) => ({
      ...row,
      updatedAt: row.frozenAt,
    }));
    return {
      rows,
      field: rows.map(({ userId, meters }): RunnerMeters => ({ userId, meters })),
      newMeters: null,
    };
  }

  async function titlesOf(userId: string, hidden: ReadonlySet<string>): Promise<ProfileTitle[]> {
    const season = keeperSeason(now());
    const [held, cities] = await Promise.all([
      conquests.listConquestsForUser(userId),
      coverage.listProfileCities(userId),
    ]);
    const finished = new Set(held.map((conquest) => conquest.areaId));
    const seasonRows = withoutHidden(
      await coverage.listSeasonCoveredMeters(
        [...new Set([...finished, ...cities.map((city) => city.areaId)])],
        season.start,
        season.end,
      ),
      hidden,
    );
    const contested = seasonRows.filter((row) => row.userId === userId).map((row) => row.areaId);
    const titles = await Promise.all(
      [...new Set([...finished, ...contested])].map(async (areaId) => {
        const picked = pickCityTitles(
          finished.has(areaId) ? withoutHidden(await conquests.listConquestsForArea(areaId), hidden) : [],
          new Map(seasonRows.filter((row) => row.areaId === areaId).map((row) => [row.userId, row.meters])),
        );
        const holds =
          picked.founderUserId === userId || picked.conquerorUserIds[0] === userId || picked.keeperUserId === userId;
        if (!holds) return [];
        const cityName = (await coverage.findCityOnProfile(userId, areaId))?.name ?? "";
        const titles: ProfileTitle[] = [];
        if (picked.founderUserId === userId) titles.push({ areaId, cityName, title: "founder" });
        if (picked.conquerorUserIds[0] === userId) titles.push({ areaId, cityName, title: "conqueror" });
        if (picked.keeperUserId === userId) titles.push({ areaId, cityName, title: "keeper" });
        return titles;
      }),
    );
    return titles.flat();
  }

  async function badgesOf(userId: string): Promise<ProfileBadge[]> {
    const badges = await Promise.all(
      (await runnerStats.listBadges(userId)).map((row) => toProfileBadge(coverage, row)),
    );
    return badges.filter((badge): badge is ProfileBadge => badge !== null);
  }

  return {
    freezeSeason,

    async getBoard(viewerId, board, scope, limit, requestedSeasonId) {
      const liveSeasonId = keeperSeason(now()).id;
      const past = board === "season" && requestedSeasonId !== undefined && requestedSeasonId < liveSeasonId;
      const seasonId = past ? requestedSeasonId : liveSeasonId;
      const [absences, rivalIds, frozen] = await Promise.all([
        users.listRankingAbsences(),
        conquests.listAllRivalIds(viewerId),
        runnerStats.listFrozenSeasonIds(),
      ]);
      const hidden = hiddenFrom(absences, viewerId, rivalIds);
      const { rows, field, newMeters } = await (past
        ? frozenField(seasonId, hidden)
        : rankedField(board, seasonId, hidden));
      const rivalSet = new Set(rivalIds);
      const inScope = field.filter(
        (runner) => scope === "everyone" || runner.userId === viewerId || rivalSet.has(runner.userId),
      );
      let top: RankedRunnerMeters[];
      let you: RankedRunnerMeters | null;
      let total: number;
      if (hidden.has(viewerId)) {
        // An opted-out viewer sees the others but holds no place, as on city boards (ADR 0033).
        const ranked = rankByMeters(inScope);
        [top, you, total] = [ranked.slice(0, limit), null, ranked.length];
      } else {
        ({ top, you, total } = rankRunnersByMeters(inScope, viewerId, limit));
      }

      const shown = [...top, ...(you ? [you] : [])];
      const profiles = new Map((await users.findByIds(shown.map((runner) => runner.userId))).map((u) => [u.id, u]));
      const openable = [...profiles.values()].filter((profile) => canOpen(viewerId, profile, rivalSet));
      const worn = await wornBadges(
        { coverage, runnerStats },
        openable.map((profile) => profile.id),
      );
      const openIds = new Set(openable.map((profile) => profile.id));
      const toEntry = ({ userId, rank, meters }: RankedRunnerMeters): BoardEntry => {
        const profile = profiles.get(userId);
        const open = profile !== undefined && openIds.has(userId);
        return {
          rank,
          meters,
          isYou: userId === viewerId,
          profileId: open ? userId : null,
          displayName: open ? profile.displayName : null,
          avatarUrl: open ? profile.avatarUrl : null,
          wornBadge: worn.get(userId) ?? null,
        };
      };
      const latest = rows.reduce<Date | null>(
        (max, row) => (max === null || row.updatedAt > max ? row.updatedAt : max),
        null,
      );
      const closing = past ? seasonOf(seasonId) : null;
      const finalAt = closing && latest && latest < finalFrom(closing) ? finalFrom(closing) : null;
      return {
        board,
        scope,
        seasonId,
        seasons: [liveSeasonId, ...frozen],
        updatedAt: latest?.toISOString() ?? null,
        finalAt: finalAt?.toISOString() ?? null,
        total,
        entries: top.map(toEntry),
        you: you ? toEntry(you) : null,
        yourNewMeters: you && board === "season" && newMeters ? (newMeters.get(viewerId) ?? 0) : null,
      };
    },

    async getProfile(viewerId, profileId) {
      const [target, rivalIds, absences] = await Promise.all([
        users.findById(profileId),
        conquests.listAllRivalIds(viewerId),
        users.listRankingAbsences(),
      ]);
      const isYou = profileId === viewerId;
      if (!target || !canOpen(viewerId, target, new Set(rivalIds))) return null;
      const hidden = hiddenFrom(absences, viewerId, rivalIds);
      // Opted out means absent from rankings for everyone else, profile included (ADR 0033).
      if (hidden.has(profileId) && !isYou) return null;

      const seasonId = keeperSeason(now()).id;
      const [stats, titles, badges, worn, season, alltime] = await Promise.all([
        runnerStats.findStats(profileId),
        titlesOf(profileId, hidden),
        badgesOf(profileId),
        runnerStats.listWornBadges([profileId]),
        rankedField("season", seasonId, hidden),
        rankedField("alltime", seasonId, hidden),
      ]);
      const rankOn = (field: readonly RunnerMeters[]) => {
        const { you, total } = rankRunnersByMeters(field, profileId, 1);
        return { rank: you.rank, total };
      };
      const visibility = parseProfileVisibility(target.profileVisibility) ?? DEFAULT_PROFILE_VISIBILITY;
      return {
        profileId,
        isYou,
        isPublic: visibility === "public",
        displayName: target.displayName,
        avatarUrl: target.avatarUrl,
        stats: stats
          ? {
              uniqueMeters: stats.uniqueMeters,
              communesExplored: stats.communesExplored,
              citiesCompleted: stats.citiesCompleted,
              seasonId,
              seasonMeters: metersOn("season", stats, seasonId),
              seasonNewMeters: newMetersIn(seasonId, stats),
              updatedAt: stats.updatedAt.toISOString(),
            }
          : null,
        ranks: hidden.has(profileId) ? null : { season: rankOn(season.field), alltime: rankOn(alltime.field) },
        titles,
        badges,
        wornBadgeId: worn[0]?.badgeId ?? null,
        // A runner with no stats yet still sees the first tier of each family: what there is to earn.
        nextBadges: nextBadges(
          stats
            ? {
                uniqueMeters: stats.uniqueMeters,
                communesExplored: stats.communesExplored,
                season: { id: seasonId, meters: newMetersIn(seasonId, stats) },
              }
            : { uniqueMeters: 0, communesExplored: 0, season: null },
        ),
      };
    },
  };
}

import { randomBytes } from "node:crypto";

import { earnedBadges } from "@/lib/conquest/badges";
import { isCityComplete, keeperSeason, pickCityTitles } from "@/lib/conquest/city-titles";
import { rankingWindow, rankRunners, type RankedRunner } from "@/lib/conquest/ranking";
import { exploredCommunes, uniqueStreetMeters } from "@/lib/conquest/runner-score";
import { decideInvite, inviteExpiresAt } from "@/lib/conquest/invite";
import {
  canSeeRunner,
  DEFAULT_PROFILE_VISIBILITY,
  parseProfileVisibility,
  hiddenFrom,
  withoutHidden,
  type ProfileVisibility,
  type RankingScope,
} from "@/lib/conquest/visibility";
import { toCoverageShare, toStrictCoverageShare, type CityCoverage } from "@/lib/coverage/street-coverage";
import { wornBadges, type ProfileBadge } from "@/server/conquest/profile-badge";
import type { User } from "@/server/db/schema";
import type { ConquestRepository } from "@/server/repositories/conquest-repository";
import type { CoverageRepository } from "@/server/repositories/coverage-repository";
import type { RunnerStatsRepository } from "@/server/repositories/runner-stats-repository";
import type { UserCityRepository } from "@/server/repositories/user-city-repository";
import type { UserRepository } from "@/server/repositories/user-repository";

export class InviteNotFoundError extends Error {
  constructor() {
    super("Invite not found");
    this.name = "InviteNotFoundError";
  }
}
export class InviteExpiredError extends Error {
  constructor() {
    super("Invite expired");
    this.name = "InviteExpiredError";
  }
}
export class InviteOwnError extends Error {
  constructor() {
    super("Cannot accept your own invite");
    this.name = "InviteOwnError";
  }
}
export class CityNotOnProfileError extends Error {
  constructor() {
    super("This city is not on the runner's profile");
    this.name = "CityNotOnProfileError";
  }
}

/**
 * Stands for the id of a title holder the viewer may not see: with the real one, a private runner's public share
 * page could be opened (ADR 0044: "no id"). A string, not null: the released iOS app decodes `userId` as required.
 */
export const HIDDEN_RUNNER_ID = "";

export type NamedRunner = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
};

export type RivalOnBoard = NamedRunner & {
  share: number | null;
  coveredMeters: number;
  totalMeters: number;
  completedAt: string | null;
  completionDistanceMeters: number | null;
  keeperMeters: number;
};

export type CityBoard = {
  areaId: number;
  name: string;
  seasonId: string;
  you: RivalOnBoard & { isFounder: boolean; isKeeper: boolean };
  rivals: RivalOnBoard[];
  hall: {
    founder: NamedRunner | null;
    keeper: NamedRunner | null;
    conquerors: Array<NamedRunner & { completionDistanceMeters: number; rank: number }>;
    /** First of each finished month, latest first; a null name is a runner the viewer may not see. */
    champions: Array<{ seasonId: string; meters: number; isYou: boolean; displayName: string | null }>;
  };
};

/** One line of a city ranking. A private runner has no name, avatar or id: nothing to trace back. */
export type RankingEntry = {
  rank: number;
  /** Share of the city's streets, run this month or since the first run depending on the board. */
  share: number;
  meters: number;
  isYou: boolean;
  /** Set only when the viewer may open that runner's profile, as on the global board (ADR 0044). */
  profileId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  /** The badge on their photo, for a runner the viewer may open. */
  wornBadge: ProfileBadge | null;
};

/** A title holder on a public page: named only with a public profile; null name means an anonymous runner. */
export type PublicTitleHolder = { displayName: string | null };

/** A city's ranking as anyone may see it, signed in or not: no ids, names only for public profiles. */
export type PublicCityBoard = {
  total: number;
  entries: Array<{ rank: number; share: number; displayName: string | null }>;
  founder: PublicTitleHolder | null;
  conqueror: PublicTitleHolder | null;
  keeper: PublicTitleHolder | null;
};

/** The distinct streets of this month, or every street since the first run (ADR 0101). */
export type CityRankingBoard = "season" | "alltime";

export type CityRanking = {
  areaId: number;
  name: string;
  scope: RankingScope;
  board: CityRankingBoard;
  total: number;
  entries: RankingEntry[];
  /**
   * Null when the viewer opted out of rankings: they see the others, never a place of their own. At 0 m, one place past
   * the last: not ranked, not in `total`.
   */
  you: RankingEntry | null;
};

/** The viewer's place in each of their cities, out of how many runners: everything the Conquest list shows. */
export type CityRanks = {
  cities: Array<{
    areaId: number;
    rank: number;
    total: number;
    /** This month's place; null when they ran no street there yet this month. */
    season: { rank: number; total: number } | null;
  }>;
};

export type InvitePreview = {
  areaId: number;
  cityName: string;
  inviterName: string;
  inviterShare: number | null;
  founderOpen: boolean;
  conquerorOpen: boolean;
  keeperOpen: boolean;
};

/** A runner's standing in one city, for a public share card. The name only when their profile is public. */
export type ScorePreview = {
  areaId: number;
  cityName: string;
  runnerName: string | null;
  rank: number;
  total: number;
  share: number;
};

/** A badge this refresh unlocked; a Conquest badge carries its city's name for the notification. */
export type NewBadge = { id: string; cityName: string | null };

export type ConquestService = {
  /** Records completed cities, board figures and badges; returns the badges unlocked by this call. */
  refreshForUser: (userId: string) => Promise<{ newBadges: NewBadge[] }>;
  /** `agrees`: the runner was told what others will see, and said yes (ADR 0112). */
  setVisibility: (userId: string, visibility: ProfileVisibility, agrees?: boolean) => Promise<void>;
  createInvite: (userId: string, areaId: number) => Promise<{ token: string; expiresAt: Date }>;
  acceptInvite: (userId: string, token: string) => Promise<{ areaId: number }>;
  previewInvite: (token: string) => Promise<InvitePreview | null>;
  getCityBoard: (viewerId: string, areaId: number) => Promise<CityBoard | null>;
  getCityRanking: (
    viewerId: string,
    areaId: number,
    limit: number,
    scope?: RankingScope,
    board?: CityRankingBoard,
  ) => Promise<CityRanking | null>;
  getCityRanks: (viewerId: string) => Promise<CityRanks>;
  previewScore: (userId: string, areaId: number) => Promise<ScorePreview | null>;
  getPublicCityBoard: (areaId: number, totalMeters: number, limit: number) => Promise<PublicCityBoard>;
};

type Dependencies = {
  users: UserRepository;
  userCities: UserCityRepository;
  coverage: CoverageRepository;
  conquests: ConquestRepository;
  runnerStats: RunnerStatsRepository;
  now?: () => Date;
  randomToken?: () => string;
};

/** An opted-out runner keeps their own conquest and season figures, but holds no title. */
function visibleCityTitles(
  conquestRows: readonly { userId: string; completedAt: Date; completionDistanceMeters: number }[],
  seasonRows: readonly { userId: string; meters: number }[],
  hidden: ReadonlySet<string>,
) {
  return pickCityTitles(
    withoutHidden(conquestRows, hidden).map(({ userId, completedAt, completionDistanceMeters }) => ({
      userId,
      completedAt,
      completionDistanceMeters,
    })),
    new Map(withoutHidden(seasonRows, hidden).map((row) => [row.userId, row.meters])),
  );
}

export function createConquestService({
  users,
  userCities,
  coverage,
  conquests,
  runnerStats,
  now = () => new Date(),
  randomToken = () => randomBytes(16).toString("hex"),
}: Dependencies): ConquestService {
  /** This month's runners of these cities, in the shape of the all-time ones. */
  async function listSeasonRunners(areaIds: readonly number[]) {
    const season = keeperSeason(now());
    const rows = await coverage.listSeasonCoveredMeters(areaIds, season.start, season.end);
    return rows.map(({ areaId, userId, meters }) => ({ areaId, userId, coveredMeters: meters }));
  }

  /**
   * Board figures and badges (ADR 0044). Badges earned by a first history import are stamped with the import's
   * time like any other, and never taken back afterwards.
   */
  async function refreshRunnerStats(
    userId: string,
    cities: readonly CityCoverage[],
    completed: readonly CityCoverage[],
    at: Date,
  ) {
    const season = keeperSeason(at);
    const { meters: seasonMeters, newMeters } = await coverage.sumSeasonMeters(userId, season.start, season.end);
    const uniqueMeters = uniqueStreetMeters(cities);
    const communesExplored = exploredCommunes(cities);
    await runnerStats.upsertStats({
      userId,
      uniqueMeters,
      communesExplored,
      citiesCompleted: completed.length,
      seasonId: season.id,
      seasonMeters,
      seasonNewMeters: newMeters,
    });
    const badges = earnedBadges({
      uniqueMeters,
      communesExplored,
      // Badges reward discovery: a usual loop run every month earns its place on the board, not a badge (ADR 0101).
      season: { id: season.id, meters: newMeters },
      completedCities: completed.map((city) => ({ areaId: city.areaId, streetLengthMeters: city.totalMeters })),
    });
    const inserted = await runnerStats.insertBadgesIfAbsent(
      userId,
      badges.map((badge) => badge.id),
      at,
    );
    const names = new Map(completed.map((city) => [`conquest:${city.areaId}`, city.name]));
    return inserted.map((id) => ({ id, cityName: names.get(id) ?? null }));
  }

  return {
    async refreshForUser(userId) {
      const cities = await coverage.listCityCoverage(userId);
      const at = now();
      const completed = cities.filter((city) => isCityComplete(toStrictCoverageShare(city)));
      for (const city of completed) {
        const distance = await coverage.sumActivityDistanceInArea(userId, city.areaId);
        await conquests.insertConquestIfAbsent({
          userId,
          areaId: city.areaId,
          completedAt: at,
          completionDistanceMeters: distance,
        });
      }
      return { newBadges: await refreshRunnerStats(userId, cities, completed, at) };
    },

    async setVisibility(userId, visibility, agrees = false) {
      await users.updateVisibility(userId, visibility, agrees ? now() : undefined);
    },

    async createInvite(userId, areaId) {
      const cities = await userCities.listByUser(userId);
      if (!cities.some((city) => city.osmRelationId === areaId)) throw new CityNotOnProfileError();
      const existing = await conquests.findReusableInvite(userId, areaId, now());
      if (existing) return { token: existing.token, expiresAt: existing.expiresAt };
      const token = randomToken();
      const expiresAt = inviteExpiresAt(now());
      await conquests.insertInvite({ token, inviterId: userId, areaId, expiresAt });
      return { token, expiresAt };
    },

    async acceptInvite(userId, token) {
      const decision = decideInvite(await conquests.findInvite(token), userId, now());
      if (decision.status === "not-found") throw new InviteNotFoundError();
      if (decision.status === "expired") throw new InviteExpiredError();
      if (decision.status === "own-invite") return { areaId: decision.areaId };
      await conquests.insertRivalry(decision.areaId, decision.inviterId, userId);
      // Clique: every acceptor joins the inviter's existing crew on this city, so
      // the board is a shared city group — not a star where invitees only see the host.
      const crew = await conquests.listRivalIds(decision.inviterId, decision.areaId);
      for (const rivalId of crew) {
        if (rivalId === userId) continue;
        await conquests.insertRivalry(decision.areaId, userId, rivalId);
      }
      if (!decision.alreadyRivals) await conquests.markInviteAccepted(token, userId);
      const inviterCities = await userCities.listByUser(decision.inviterId);
      const city = inviterCities.find((entry) => entry.osmRelationId === decision.areaId);
      if (city) await userCities.upsertMany(userId, [city]);
      return { areaId: decision.areaId };
    },

    async previewInvite(token) {
      const invite = await conquests.findInvite(token);
      if (!invite || invite.expiresAt.getTime() <= now().getTime()) return null;
      const inviter = await users.findById(invite.inviterId);
      const season = keeperSeason(now());
      const [cities, coverageCities, conquestRows, seasonRows, absences] = await Promise.all([
        inviter ? userCities.listByUser(inviter.id) : Promise.resolve([]),
        inviter ? coverage.listCityCoverage(inviter.id) : Promise.resolve([]),
        conquests.listConquestsForArea(invite.areaId),
        coverage.listSeasonCoveredMeters([invite.areaId], season.start, season.end),
        users.listRankingAbsences(),
      ]);
      const hidden = hiddenFrom(absences);
      const city = cities.find((entry) => entry.osmRelationId === invite.areaId);
      const coverageCity = coverageCities.find((entry) => entry.areaId === invite.areaId);
      const titles = pickCityTitles(
        withoutHidden(conquestRows, hidden).map((row) => ({
          userId: row.userId,
          completedAt: row.completedAt,
          completionDistanceMeters: row.completionDistanceMeters,
        })),
        new Map(withoutHidden(seasonRows, hidden).map((row) => [row.userId, row.meters])),
      );
      return {
        areaId: invite.areaId,
        cityName: city?.name ?? "this city",
        inviterName: inviter?.displayName ?? "A runner",
        inviterShare: coverageCity ? toCoverageShare(coverageCity) : null,
        founderOpen: titles.founderUserId == null,
        conquerorOpen: titles.conquerorUserIds.length === 0,
        keeperOpen: titles.keeperUserId == null,
      };
    },

    async getCityBoard(viewerId, areaId) {
      // One pass over the city's runners instead of the full coverage of the viewer, then of each rival.
      const season = keeperSeason(now());
      const [viewer, city, runners, rivalIds, conquestRows, seasonRows, absences, past] = await Promise.all([
        users.findById(viewerId),
        coverage.findCityOnProfile(viewerId, areaId),
        coverage.listCityRankings([areaId]),
        conquests.listRivalIds(viewerId, areaId),
        conquests.listConquestsForArea(areaId),
        coverage.listSeasonCoveredMeters([areaId], season.start, season.end),
        users.listRankingAbsences(),
        conquests.listCityChampions(areaId),
      ]);
      if (!viewer || !city) return null;
      const hidden = hiddenFrom(absences, viewerId, rivalIds);
      const seasonMeters = new Map(seasonRows.map((row) => [row.userId, row.meters]));
      const titles = visibleCityTitles(conquestRows, seasonRows, hidden);

      const pastChampions = withoutHidden(past, hidden);
      const titled = [...conquestRows, ...pastChampions].map((row) => row.userId);
      // The Keeper need not have finished the city.
      const relatedIds = [
        ...new Set([viewerId, ...rivalIds, ...titled, ...(titles.keeperUserId ? [titles.keeperUserId] : [])]),
      ];
      const profiles = new Map((await users.findByIds(relatedIds)).map((user) => [user.id, user]));
      const rivalSet = new Set(rivalIds);
      const conquestByUser = new Map(conquestRows.map((row) => [row.userId, row]));

      type Covered = { coveredMeters: number; totalMeters: number };
      const coverages = new Map<string, Covered>(
        runners.map((runner) => [
          runner.userId,
          { coveredMeters: runner.coveredMeters, totalMeters: city.totalMeters },
        ]),
      );
      const own = coverages.get(viewerId) ?? { coveredMeters: 0, totalMeters: city.totalMeters };

      const toNamed = (userId: string, asTitle = false): NamedRunner | null => {
        const profile = profiles.get(userId);
        const visibility = parseProfileVisibility(profile?.profileVisibility) ?? DEFAULT_PROFILE_VISIBILITY;
        if (canSeeRunner({ viewerId, targetId: userId, rivalIds: rivalSet, visibility })) {
          return { userId, displayName: profile?.displayName ?? "Runner", avatarUrl: profile?.avatarUrl ?? null };
        }
        return asTitle ? { userId: HIDDEN_RUNNER_ID, displayName: "Hidden runner", avatarUrl: null } : null;
      };

      const toRival = (userId: string, coverageRow: Covered | undefined): RivalOnBoard => {
        const named = toNamed(userId) ?? { userId, displayName: "Runner", avatarUrl: null };
        const conquest = conquestByUser.get(userId);
        return {
          ...named,
          share: coverageRow ? toCoverageShare({ status: "ready", ...coverageRow }) : null,
          coveredMeters: coverageRow?.coveredMeters ?? 0,
          totalMeters: coverageRow?.totalMeters ?? 0,
          completedAt: conquest?.completedAt.toISOString() ?? null,
          completionDistanceMeters: conquest?.completionDistanceMeters ?? null,
          keeperMeters: seasonMeters.get(userId) ?? 0,
        };
      };

      const hallConquerors = titles.conquerorUserIds.flatMap((userId, index) => {
        const named = toNamed(userId);
        const conquest = conquestByUser.get(userId);
        if (!named || !conquest) return [];
        return [{ ...named, completionDistanceMeters: conquest.completionDistanceMeters, rank: index + 1 }];
      });

      return {
        areaId,
        name: city.name,
        seasonId: season.id,
        you: {
          ...toRival(viewerId, own),
          isFounder: titles.founderUserId === viewerId,
          isKeeper: titles.keeperUserId === viewerId,
        },
        rivals: rivalIds.map((rivalId) => toRival(rivalId, coverages.get(rivalId))),
        hall: {
          founder: titles.founderUserId ? toNamed(titles.founderUserId, true) : null,
          keeper: titles.keeperUserId ? toNamed(titles.keeperUserId, true) : null,
          conquerors: hallConquerors.slice(0, 5),
          champions: pastChampions.map(({ seasonId, userId, meters }) => ({
            seasonId,
            meters,
            isYou: userId === viewerId,
            displayName: toNamed(userId)?.displayName ?? null,
          })),
        },
      };
    },

    async getCityRanking(viewerId, areaId, limit, scope = "everyone", board = "alltime") {
      // The city alone, and alongside the rest: the viewer's coverage of all their cities was the slowest query
      // here and only served to find this one.
      const [city, allRunners, rivalIds, absences] = await Promise.all([
        coverage.findCityOnProfile(viewerId, areaId),
        board === "season" ? listSeasonRunners([areaId]) : coverage.listCityRankings([areaId]),
        conquests.listRivalIds(viewerId, areaId),
        users.listRankingAbsences(),
      ]);
      if (!city) return null;
      const hidden = hiddenFrom(absences, viewerId, rivalIds);
      const rivalSet = new Set(rivalIds);
      const inScope = (userId: string) => scope === "everyone" || userId === viewerId || rivalSet.has(userId);
      const runners = withoutHidden(allRunners, hidden).filter((runner) => inScope(runner.userId));
      let top: RankedRunner[];
      let you: RankedRunner | null;
      let total: number;
      if (hidden.has(viewerId)) {
        const ranked = rankRunners(runners, city.totalMeters);
        [top, you, total] = [ranked.slice(0, limit), null, ranked.length];
      } else {
        ({ top, you, total } = rankingWindow(
          runners,
          // Only used when the viewer has no credited street there, hence no row among the runners.
          { userId: viewerId, coveredMeters: 0 },
          city.totalMeters,
          limit,
        ));
      }
      const shown = new Set([...(you ? [you] : []), ...top].map((runner) => runner.userId));
      const profiles = new Map((await users.findByIds([...shown])).map((user) => [user.id, user]));

      const isNamed = ({ id, profileVisibility }: User) => {
        const visibility = parseProfileVisibility(profileVisibility) ?? DEFAULT_PROFILE_VISIBILITY;
        return canSeeRunner({ viewerId, targetId: id, rivalIds: rivalSet, visibility });
      };
      const worn = await wornBadges(
        { coverage, runnerStats },
        [...profiles.values()].filter(isNamed).map((profile) => profile.id),
      );
      const toEntry = ({ userId, rank, share }: RankedRunner): RankingEntry => {
        const profile = profiles.get(userId);
        const named = profile && isNamed(profile);
        return {
          rank,
          share,
          meters: share * city.totalMeters,
          isYou: userId === viewerId,
          profileId: named ? userId : null,
          displayName: named ? profile.displayName : null,
          avatarUrl: named ? profile.avatarUrl : null,
          wornBadge: worn.get(userId) ?? null,
        };
      };

      return {
        areaId,
        name: city.name,
        scope,
        board,
        total,
        entries: top.map(toEntry),
        you: you ? toEntry(you) : null,
      };
    },

    async getCityRanks(viewerId) {
      // The viewer's cities as plain rows, every city's runners in one query: the viewer's own coverage is already
      // among those runners, so computing it apart only doubled the work.
      const [cities, absences, rivalries] = await Promise.all([
        coverage.listProfileCities(viewerId),
        users.listRankingAbsences(),
        conquests.listRivalries(viewerId),
      ]);
      // Opted out: no place anywhere, so the Conquest list shows no rank.
      if (absences.optedOut.has(viewerId)) return { cities: [] };
      const areaIds = cities.map((city) => city.areaId);
      const [everRan, ranThisMonth] = (
        await Promise.all([coverage.listCityRankings(areaIds), listSeasonRunners(areaIds)])
      ).map((runners) => Map.groupBy(runners, (runner) => runner.areaId));
      return {
        cities: cities.map(({ areaId, totalMeters }) => {
          const rivalIds = rivalries.filter((rivalry) => rivalry.areaId === areaId).map((rivalry) => rivalry.rivalId);
          const hidden = hiddenFrom(absences, viewerId, rivalIds);
          const placeAmong = (runners: typeof everRan) => {
            const { you, total } = rankingWindow(
              withoutHidden(runners?.get(areaId) ?? [], hidden),
              // Only used when the viewer has no credited street there.
              { userId: viewerId, coveredMeters: 0 },
              totalMeters,
              0,
            );
            return { rank: you.rank, total };
          };
          const season = placeAmong(ranThisMonth);
          return { areaId, ...placeAmong(everRan), season: season.rank > season.total ? null : season };
        }),
      };
    },

    async getPublicCityBoard(areaId, totalMeters, limit) {
      const season = keeperSeason(now());
      const [runners, conquestRows, seasonRows, absences] = await Promise.all([
        coverage.listCityRankings([areaId]),
        conquests.listConquestsForArea(areaId),
        coverage.listSeasonCoveredMeters([areaId], season.start, season.end),
        users.listRankingAbsences(),
      ]);
      const hidden = hiddenFrom(absences);
      const titles = visibleCityTitles(conquestRows, seasonRows, hidden);
      const ranked = rankRunners(withoutHidden(runners, hidden), totalMeters);
      const top = ranked.slice(0, limit);
      const [founderId, conquerorId, keeperId] = [
        titles.founderUserId,
        titles.conquerorUserIds[0] ?? null,
        titles.keeperUserId,
      ];
      const holderIds = [founderId, conquerorId, keeperId].filter((id): id is string => id !== null);
      const shownIds = [...new Set([...top.map((runner) => runner.userId), ...holderIds])];
      const profiles = new Map((await users.findByIds(shownIds)).map((user) => [user.id, user]));
      const publicName = (userId: string) => {
        const profile = profiles.get(userId);
        return parseProfileVisibility(profile?.profileVisibility) === "public" ? profile!.displayName : null;
      };
      const holder = (userId: string | null) => (userId ? { displayName: publicName(userId) } : null);
      return {
        total: ranked.length,
        entries: top.map(({ userId, rank, share }) => ({ rank, share, displayName: publicName(userId) })),
        founder: holder(founderId),
        conqueror: holder(conquerorId),
        keeper: holder(keeperId),
      };
    },

    async previewScore(userId, areaId) {
      const [runner, cities, absences] = await Promise.all([
        users.findById(userId),
        coverage.listCityCoverage(userId),
        users.listRankingAbsences(),
      ]);
      const city = cities.find((entry) => entry.areaId === areaId);
      // Their own link, shown by themselves: an anonymous runner shares the place they would hold.
      const hidden = hiddenFrom(absences, userId);
      // An opted-out runner has no rank to show off: an old share link stops working.
      if (!runner || !city || hidden.has(userId)) return null;
      const { you, total } = rankingWindow(
        withoutHidden(await coverage.listCityRankings([areaId]), hidden),
        { userId, coveredMeters: city.coveredMeters },
        city.totalMeters,
        0,
      );
      // Nothing run there: not ranked, so no score to show.
      if (you.share === 0) return null;
      // The link outlives the moment it was shared: a profile turned private later stops naming its owner.
      const isPublic = parseProfileVisibility(runner.profileVisibility) === "public";
      return {
        areaId,
        cityName: city.name,
        runnerName: isPublic ? runner.displayName : null,
        rank: you.rank,
        total,
        share: you.share,
      };
    },
  };
}

import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { KEEPER_MIN_METERS, type SeasonWindow } from "@/lib/conquest/city-titles";
import { orderedUserPair } from "@/lib/conquest/visibility";
import { COVERAGE_RULES } from "@/server/coverage/coverage-rules";
import type { Database } from "@/server/db/client";
import {
  cityConquests,
  cityInvites,
  cityRivalries,
  citySeasonChampions,
  cityZones,
  zoneSeasonChampions,
  type CityConquest,
  type CityInvite,
} from "@/server/db/schema";

import { streetsRunDuring } from "./coverage-repository";

/** Who came first in a city or a neighbourhood during a finished month (ADR 0101). */
export type SeasonChampion = { seasonId: string; userId: string; meters: number };

export type ConquestRepository = {
  insertConquestIfAbsent: (row: {
    userId: string;
    areaId: number;
    completedAt: Date;
    completionDistanceMeters: number;
  }) => Promise<void>;
  listConquestsForArea: (areaId: number) => Promise<CityConquest[]>;
  listConquestsForUser: (userId: string) => Promise<CityConquest[]>;
  findInvite: (token: string) => Promise<CityInvite | undefined>;
  findReusableInvite: (inviterId: string, areaId: number, now: Date) => Promise<CityInvite | undefined>;
  insertInvite: (row: { token: string; inviterId: string; areaId: number; expiresAt: Date }) => Promise<void>;
  markInviteAccepted: (token: string, acceptedBy: string) => Promise<void>;
  insertRivalry: (areaId: number, userA: string, userB: string) => Promise<void>;
  listRivalIds: (userId: string, areaId: number) => Promise<string[]>;
  /** Each rivalry of the runner, with the city it is on. */
  listRivalries: (userId: string) => Promise<{ areaId: number; rivalId: string }[]>;
  /** Everyone the runner shares a rivalry with, on any city, each once. */
  listAllRivalIds: (userId: string) => Promise<string[]>;
  /**
   * Records who came first in every city and neighbourhood during a finished month, among runners in the rankings who
   * had an account by its end. A place already recorded for that month keeps its champion.
   */
  recordSeasonChampions: (season: SeasonWindow, hiddenUserIds: ReadonlySet<string>) => Promise<void>;
  /** Latest month first. */
  listCityChampions: (areaId: number) => Promise<SeasonChampion[]>;
  /** Those of every neighbourhood of these cities, latest month first. */
  listZoneChampions: (areaIds: readonly number[]) => Promise<(SeasonChampion & { zoneId: number })[]>;
};

export function createConquestRepository(database: Database): ConquestRepository {
  return {
    async insertConquestIfAbsent(row) {
      await database
        .insert(cityConquests)
        .values(row)
        .onConflictDoNothing({ target: [cityConquests.userId, cityConquests.areaId] });
    },
    async listConquestsForArea(areaId) {
      return database.query.cityConquests.findMany({ where: eq(cityConquests.areaId, areaId) });
    },
    async listConquestsForUser(userId) {
      return database.query.cityConquests.findMany({ where: eq(cityConquests.userId, userId) });
    },
    async findInvite(token) {
      return database.query.cityInvites.findFirst({ where: eq(cityInvites.token, token) });
    },
    async findReusableInvite(inviterId, areaId, now) {
      return database.query.cityInvites.findFirst({
        where: and(
          eq(cityInvites.inviterId, inviterId),
          eq(cityInvites.areaId, areaId),
          gt(cityInvites.expiresAt, now),
        ),
      });
    },
    async insertInvite(row) {
      await database.insert(cityInvites).values(row);
    },
    async markInviteAccepted(token, acceptedBy) {
      await database.update(cityInvites).set({ acceptedBy }).where(eq(cityInvites.token, token));
    },
    async insertRivalry(areaId, userA, userB) {
      const pair = orderedUserPair(userA, userB);
      await database
        .insert(cityRivalries)
        .values({ areaId, ...pair })
        .onConflictDoNothing();
    },
    async listRivalIds(userId, areaId) {
      const rows = await database.execute<{ other_id: string }>(sql`
        SELECT CASE WHEN user_low = ${userId} THEN user_high ELSE user_low END AS other_id
        FROM city_rivalries
        WHERE area_id = ${areaId} AND (user_low = ${userId} OR user_high = ${userId})
      `);
      return rows.map((row) => row.other_id);
    },
    async listRivalries(userId) {
      const rows = await database.execute<{ area_id: string; rival_id: string }>(sql`
        SELECT area_id, CASE WHEN user_low = ${userId} THEN user_high ELSE user_low END AS rival_id
        FROM city_rivalries WHERE user_low = ${userId} OR user_high = ${userId}
      `);
      return rows.map((row) => ({ areaId: Number(row.area_id), rivalId: row.rival_id }));
    },
    async listAllRivalIds(userId) {
      const rows = await database.execute<{ other_id: string }>(sql`
        SELECT DISTINCT CASE WHEN user_low = ${userId} THEN user_high ELSE user_low END AS other_id
        FROM city_rivalries
        WHERE user_low = ${userId} OR user_high = ${userId}
      `);
      return rows.map((row) => row.other_id);
    },
    async recordSeasonChampions({ id, start, end }, hiddenUserIds) {
      const hidden = sql`ARRAY[${sql.join(
        [...hiddenUserIds].map((userId) => sql`${userId}`),
        sql`, `,
      )}]::uuid[]`;
      /** The runner with the most distinct streets in each place; `place` is a column of `street_segments`. */
      const firstIn = (place: ReturnType<typeof sql>, runs?: ReturnType<typeof sql>) => sql`
        SELECT DISTINCT ON (place) ${id}, place, user_id, meters
        FROM (
          SELECT ${place} AS place, ran.user_id, sum(street.length_meters)::float8 AS meters
          FROM ${streetsRunDuring(start, end, COVERAGE_RULES.minCoveredShare, runs)} AS ran
          JOIN users ON users.id = ran.user_id AND users.created_at < ${end.toISOString()}::timestamptz
          JOIN street_segments AS street ON street.id = ran.segment_id AND street.counts_for_coverage
          WHERE ran.user_id <> ALL(${hidden}) AND ${place} IS NOT NULL
          GROUP BY ${place}, ran.user_id
        ) AS run
        WHERE meters >= ${KEEPER_MIN_METERS}
        ORDER BY place, meters DESC, user_id
      `;
      await database.transaction(async (transaction) => {
        await transaction.execute(sql`
          INSERT INTO city_season_champions (season_id, area_id, user_id, meters)
          ${firstIn(sql`street.area_id`)} ON CONFLICT DO NOTHING
        `);
        await transaction.execute(sql`
          INSERT INTO zone_season_champions (season_id, zone_id, user_id, meters)
          ${firstIn(sql`street.zone_id`, sql`activities.source = 'cityfil'`)} ON CONFLICT DO NOTHING
        `);
      });
    },
    async listCityChampions(areaId) {
      return database
        .select({
          seasonId: citySeasonChampions.seasonId,
          userId: citySeasonChampions.userId,
          meters: citySeasonChampions.meters,
        })
        .from(citySeasonChampions)
        .where(eq(citySeasonChampions.areaId, areaId))
        .orderBy(desc(citySeasonChampions.seasonId));
    },
    async listZoneChampions(areaIds) {
      return database
        .select({
          seasonId: zoneSeasonChampions.seasonId,
          zoneId: zoneSeasonChampions.zoneId,
          userId: zoneSeasonChampions.userId,
          meters: zoneSeasonChampions.meters,
        })
        .from(zoneSeasonChampions)
        .innerJoin(cityZones, eq(cityZones.id, zoneSeasonChampions.zoneId))
        .where(inArray(cityZones.areaId, [...areaIds]))
        .orderBy(desc(zoneSeasonChampions.seasonId));
    },
  };
}

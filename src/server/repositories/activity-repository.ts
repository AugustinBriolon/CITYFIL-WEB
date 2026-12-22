import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";
import { activities, stravaAccounts, type Activity, type NewActivity } from "@/server/db/schema";
import { recordedRunExternalIdIn } from "@/server/runs/recorded-run-id";
import type { StravaId } from "@/server/strava/strava-types";

/** A run recorded in the app, stored by Cityfil itself rather than imported from Strava. */
export type RecordedActivity = Omit<NewActivity, "stravaActivityId" | "source" | "externalId"> & { externalId: string };

/**
 * A run as lists read it: without its full trace, which only street matching reads, inside the database. It is
 * half of a run's bytes, and loading it at every hop of a looping chain sent 32 GB out on 2026-12-11.
 */
export type ListedActivity = Omit<Activity, "fullPolyline">;

export type ActivityRepository = {
  listByUser: (userId: string) => Promise<ListedActivity[]>;
  countForUser: (userId: string) => Promise<number>;
  /**
   * Imports Strava activities. The Strava copy of a run recorded in the app is skipped: Cityfil already stores that
   * run, and keeping both would count it twice. So is the Strava side of a run read from Apple Health.
   */
  /** Stores runs read from Strava, only for runners it is still connected to. */
  upsertMany: (records: NewActivity[]) => Promise<void>;
  /**
   * Stores a run recorded in the app under an id from a negative range Strava never uses, once per external id:
   * a retried upload answers the id already given.
   */
  insertRecorded: (record: RecordedActivity) => Promise<StravaId>;
  /**
   * Stores runs read from Apple Health; returns how many were new. One already held by Cityfil (sent before, or
   * recorded in the app at the same time) is skipped. One imported from Strava is replaced, keeping its name: the same
   * run, from a source Cityfil may show to others.
   */
  insertFromHealth: (userId: string, records: readonly RecordedActivity[]) => Promise<number>;
  deleteForUser: (userId: string, stravaActivityId: StravaId) => Promise<void>;
  /**
   * Runs whose details were never read, oldest first: their full trace is still to fetch (ADR 0052). Only runners
   * who can be asked: a Strava account sharing activities, so a runner without one never holds up the others.
   */
  listWithoutFullTrace: (limit: number, scope?: { userId: string }) => Promise<{ id: StravaId; userId: string }[]>;
  /** Stores a run's full trace (empty when Strava has none) and sends the run back to street matching. */
  setFullTrace: (stravaActivityId: StravaId, fullPolyline: string) => Promise<void>;
};

type RunTimes = Pick<NewActivity, "startDate" | "movingTimeSeconds">;

const endOf = (run: RunTimes) => run.startDate.getTime() + run.movingTimeSeconds * 1000;

/** The same run seen by two sources: they start seconds apart and pause differently, but share most of their time. */
export function isSameRun(one: RunTimes, other: RunTimes): boolean {
  const shared = Math.min(endOf(one), endOf(other)) - Math.max(one.startDate.getTime(), other.startDate.getTime());
  return shared > 0 && shared >= 500 * Math.min(one.movingTimeSeconds, other.movingTimeSeconds);
}

/** No run lasts longer: bounds the runs read to look for the same one (upload bodies refuse a longer one). */
const LONGEST_RUN_MS = 2 * 24 * 60 * 60 * 1000;

export function createActivityRepository(database: Database): ActivityRepository {
  /** The runner's stored runs that could overlap any of `records`. */
  async function listAround(executor: Pick<Database, "select">, userId: string, records: readonly RunTimes[]) {
    const starts = records.map((record) => record.startDate.getTime());
    return executor
      .select({
        id: activities.stravaActivityId,
        source: activities.source,
        name: activities.name,
        externalId: activities.externalId,
        startDate: activities.startDate,
        movingTimeSeconds: activities.movingTimeSeconds,
      })
      .from(activities)
      .where(
        and(
          eq(activities.userId, userId),
          gte(activities.startDate, new Date(Math.min(...starts) - LONGEST_RUN_MS)),
          lte(activities.startDate, new Date(Math.max(...starts) + LONGEST_RUN_MS)),
        ),
      );
  }

  /** Leaves out Strava runs Cityfil holds from Apple Health. A batch from Strava is one runner's; others pass. */
  async function withoutHealthRuns(records: NewActivity[]): Promise<NewActivity[]> {
    if (records.length === 0) return records;
    const { userId } = records[0]!;
    const own = (await listAround(database, userId, records)).filter((run) => run.source === "cityfil");
    return records.filter((record) => record.userId !== userId || !own.some((run) => isSameRun(run, record)));
  }

  async function withoutRecordedCopies(records: NewActivity[]): Promise<NewActivity[]> {
    const recordedIds = records.flatMap((record) => recordedRunExternalIdIn(record.externalId) ?? []);
    if (recordedIds.length === 0) return records;
    const stored = await database
      .select({ userId: activities.userId, externalId: activities.externalId })
      .from(activities)
      .where(and(eq(activities.source, "cityfil"), inArray(activities.externalId, recordedIds)));
    const storedKeys = new Set(stored.map(({ userId, externalId }) => `${userId} ${externalId}`));
    return records.filter(
      (record) => !storedKeys.has(`${record.userId} ${recordedRunExternalIdIn(record.externalId)}`),
    );
  }

  return {
    async listByUser(userId) {
      return database.query.activities.findMany({
        columns: { fullPolyline: false },
        where: eq(activities.userId, userId),
        orderBy: asc(activities.startDate),
      });
    },
    async countForUser(userId) {
      return database.$count(activities, eq(activities.userId, userId));
    },
    async upsertMany(incoming) {
      const records = await withoutHealthRuns(await withoutRecordedCopies(incoming));
      if (records.length === 0) return;
      await database.transaction(async (transaction) => {
        // An import still in flight when its runner disconnects Strava must not write their runs back. The lock makes
        // a disconnection wait for this write, then delete it.
        const accounts = await transaction
          .select({ userId: stravaAccounts.userId })
          .from(stravaAccounts)
          .where(inArray(stravaAccounts.userId, [...new Set(records.map((record) => record.userId))]))
          .for("key share");
        const linkedIds = new Set(accounts.map((account) => account.userId));
        const linked = records.filter((record) => linkedIds.has(record.userId));
        if (linked.length === 0) return;
        await transaction
          .insert(activities)
          .values(linked)
          .onConflictDoUpdate({
            target: activities.stravaActivityId,
            set: {
              name: sql`excluded.name`,
              sportType: sql`excluded.sport_type`,
              startDate: sql`excluded.start_date`,
              distanceMeters: sql`excluded.distance_meters`,
              movingTimeSeconds: sql`excluded.moving_time_seconds`,
              elevationGainMeters: sql`excluded.elevation_gain_meters`,
              summaryPolyline: sql`excluded.summary_polyline`,
              // The list has no device name: a later page of history must not erase what the details gave.
              manual: sql`coalesce(excluded.manual, ${activities.manual})`,
              flagged: sql`coalesce(excluded.flagged, ${activities.flagged})`,
              externalId: sql`coalesce(excluded.external_id, ${activities.externalId})`,
              uploadId: sql`coalesce(excluded.upload_id, ${activities.uploadId})`,
              deviceName: sql`coalesce(excluded.device_name, ${activities.deviceName})`,
              fullPolyline: sql`coalesce(excluded.full_polyline, ${activities.fullPolyline})`,
              // A changed trace (e.g. a cropped activity) must be matched against streets again; so must changed
              // figures, which decide whether the run earns streets at all (ADR 0048).
              coverageMatchedAt: sql`CASE WHEN ${activities.summaryPolyline} = excluded.summary_polyline AND ${activities.distanceMeters} = excluded.distance_meters AND ${activities.movingTimeSeconds} = excluded.moving_time_seconds AND coalesce(excluded.full_polyline, ${activities.fullPolyline}) IS NOT DISTINCT FROM ${activities.fullPolyline} THEN ${activities.coverageMatchedAt} END`,
              updatedAt: new Date(),
            },
            // Never let a payload move an activity to another user.
            setWhere: sql`${activities.userId} = excluded.user_id`,
          });
      });
    },
    async insertRecorded(record) {
      const [inserted] = await database
        .insert(activities)
        .values({ ...record, source: "cityfil", stravaActivityId: sql`nextval('recorded_run_ids')` })
        .onConflictDoNothing({
          target: [activities.userId, activities.externalId],
          where: sql`${activities.source} = 'cityfil'`,
        })
        .returning({ id: activities.stravaActivityId });
      if (inserted) return inserted.id;
      const [existing] = await database
        .select({ id: activities.stravaActivityId })
        .from(activities)
        .where(
          and(
            eq(activities.userId, record.userId),
            eq(activities.source, "cityfil"),
            eq(activities.externalId, record.externalId),
          ),
        );
      return existing!.id;
    },
    async insertFromHealth(userId, records) {
      if (records.length === 0) return 0;
      return database.transaction(async (transaction) => {
        // Two batches sent together must not each miss the other's runs.
        await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 66))`);
        const stored = await listAround(transaction, userId, records);
        const own = stored.filter((run) => run.source === "cityfil");
        const imported = stored.filter((run) => run.source === "strava");
        const kept: RecordedActivity[] = [];
        const replaced = new Set<StravaId>();
        for (const record of records) {
          if (own.some((run) => run.externalId === record.externalId || isSameRun(run, record))) continue;
          if (kept.some((run) => isSameRun(run, record))) continue;
          const copies = imported.filter((run) => isSameRun(run, record));
          copies.forEach((run) => replaced.add(run.id));
          kept.push({ ...record, name: copies[0]?.name ?? record.name });
        }
        if (kept.length === 0) return 0;
        await transaction.insert(activities).values(
          kept.map((record) => ({
            ...record,
            source: "cityfil" as const,
            stravaActivityId: sql`nextval('recorded_run_ids')`,
          })),
        );
        if (replaced.size > 0) {
          await transaction
            .delete(activities)
            .where(and(eq(activities.userId, userId), inArray(activities.stravaActivityId, [...replaced])));
        }
        return kept.length;
      });
    },
    async deleteForUser(userId, stravaActivityId) {
      await database
        .delete(activities)
        .where(and(eq(activities.userId, userId), eq(activities.stravaActivityId, stravaActivityId)));
    },
    async listWithoutFullTrace(limit, scope) {
      return database
        .select({ id: activities.stravaActivityId, userId: activities.userId })
        .from(activities)
        .innerJoin(stravaAccounts, eq(stravaAccounts.userId, activities.userId))
        .where(
          and(
            isNull(activities.fullPolyline),
            isNull(stravaAccounts.activityAccessDeniedAt),
            scope ? eq(activities.userId, scope.userId) : undefined,
          ),
        )
        .orderBy(asc(activities.stravaActivityId))
        .limit(limit);
    },
    async setFullTrace(stravaActivityId, fullPolyline) {
      await database
        .update(activities)
        .set({ fullPolyline, coverageMatchedAt: null, updatedAt: new Date() })
        .where(eq(activities.stravaActivityId, stravaActivityId));
    },
  };
}

import { sql } from "drizzle-orm";

import { BULK_IMPORTS_PER_DAY } from "@/lib/cities/bulk-import";
import type { Database } from "@/server/db/client";

export type CityImportJob = {
  osmRelationId: number;
  name: string;
  status: "pending" | "importing" | "failed";
  attempts: number;
};

export type CityImportQueueRepository = {
  /**
   * Enqueues cities that are not already imported into the shared `areas` table, highest priority first,
   * at most `limit` of them when given.
   */
  enqueueMissing: (
    cities: Array<{ osmRelationId: number; name: string; priority?: number }>,
    limit?: number,
  ) => Promise<number>;
  /**
   * Claims the next pending job (or retries a failed one, after a growing rest once its attempts are spent),
   * marking it importing, unless
   * {@link MAX_CONCURRENT_IMPORTS} imports already run: then it returns null.
   */
  claimNext: () => Promise<CityImportJob | null>;
  complete: (osmRelationId: number) => Promise<void>;
  /** Hands a city back after a hop that made progress: next in line again, with its retries restored. */
  release: (osmRelationId: number) => Promise<void>;
  /**
   * Puts runners' stalled imports back in line (one runner's when `userId` is given) and returns whether there
   * were any: a hop that died leaves a job nobody drives. Atomic, so concurrent callers revive a job once. A job
   * that used up its attempts is tried again after a rest.
   */
  reviveStalled: (userId?: string) => Promise<boolean>;
  fail: (osmRelationId: number, error: string) => Promise<void>;
  hasWork: () => Promise<boolean>;
  /** Whether this runner has a city waiting for street import that `claimNext` may take now. */
  hasWorkForUser: (userId: string) => Promise<boolean>;
  /** How many of this runner's cities are queued or importing now (retryable failures included). */
  countWorkForUser: (userId: string) => Promise<number>;
  /**
   * Runners with a city linked to them that neither holds its streets nor waits for them, and room for it in their
   * budget of `maxQueued` imports. A city imported without a single street is not missing: nothing more would come.
   */
  listRunnersHeldBack: (maxQueued: number, limit: number) => Promise<string[]>;
  /** Whether a street import is running now (claimed recently enough not to count as stale). */
  hasImportRunning: () => Promise<boolean>;
  /** Whether fewer than {@link MAX_CONCURRENT_IMPORTS} street imports are running now. */
  hasImportSlot: () => Promise<boolean>;
};

/**
 * Street imports running at once. Overpass's public instances give an IP two query slots, and one import sends one
 * query at a time: a third would only queue behind them (ADR 0033).
 */
export const MAX_CONCURRENT_IMPORTS = 2;

const MAX_ATTEMPTS = 3;
/** Reclaim jobs left in `importing` after a serverless timeout (fail never ran). */
const STALE_IMPORTING_INTERVAL = sql`interval '10 minutes'`;
/** Longer than a hop takes: past this, nothing is driving the job. */
const STALLED_INTERVAL = sql`interval '6 minutes'`;
const EXHAUSTED_REST_INTERVAL = sql`interval '1 hour'`;
/** A job past its attempts rests 1 h, then 2 h, 4 h ... up to 32 h before each further try. */
const MAX_REST_DOUBLINGS = 5;

/**
 * A job worth claiming: waiting, failed with attempts left, or out of attempts and rested long enough. Overpass
 * outages outlast three quick retries, and nobody revives a bulk commune (no runner), so without the rest it would
 * stay failed for good.
 */
const CLAIMABLE = sql`(
  status = 'pending'
  OR (status = 'failed' AND (
    attempts < ${MAX_ATTEMPTS}
    OR updated_at < now() - ${EXHAUSTED_REST_INTERVAL} * power(2, least(attempts - ${MAX_ATTEMPTS}, ${MAX_REST_DOUBLINGS}))
  ))
)`;

/**
 * A job may run now: a runner's always; a bulk one (negative priority, ADR 0041) only while fewer than
 * {@link BULK_IMPORTS_PER_DAY} cities started importing in the last day. The queue deletes finished jobs, so the
 * count reads `areas`, whose row is written when an import starts.
 */
const MAY_RUN_TODAY = sql`(
  priority >= 0
  OR (SELECT count(*) FROM areas WHERE created_at > now() - interval '1 day') < ${BULK_IMPORTS_PER_DAY}
)`;

/**
 * `bulkCap: false` lifts the daily cap on bulk communes, for a one-off import run by hand
 * (`pnpm osm:import-queue --ignore-daily-cap`): the script's own delay keeps it polite to Overpass.
 */
export function createCityImportQueueRepository(
  database: Database,
  { bulkCap = true }: { bulkCap?: boolean } = {},
): CityImportQueueRepository {
  const MAY_RUN_NOW = bulkCap ? MAY_RUN_TODAY : sql`true`;
  return {
    async enqueueMissing(cities, limit) {
      if (cities.length === 0) return 0;

      const unique = new Map(cities.map((city) => [city.osmRelationId, city]));
      const values = JSON.stringify(
        [...unique.values()].map((city) => ({
          osmRelationId: city.osmRelationId,
          name: city.name,
          priority: city.priority ?? 0,
        })),
      );

      // Outside the limit, which caps new rows only: a runner's city queued earlier in bulk (ADR 0041) kept the
      // bulk priority once the runner's budget was spent, and the bulk daily cap then held it back for good.
      await database.execute(sql`
        UPDATE city_import_queue AS job
        SET priority = (item->>'priority')::int
        FROM jsonb_array_elements(${values}::jsonb) AS item
        WHERE job.osm_relation_id = (item->>'osmRelationId')::bigint
          AND job.priority < (item->>'priority')::int
      `);
      if (limit === 0) return 0;

      const rows = await database.execute<{ osm_relation_id: string }>(sql`
        INSERT INTO city_import_queue (osm_relation_id, name, status, priority)
        SELECT (item->>'osmRelationId')::bigint, item->>'name', 'pending', COALESCE((item->>'priority')::int, 0)
        FROM jsonb_array_elements(${values}::jsonb) AS item
        WHERE NOT EXISTS (
          SELECT 1 FROM areas
          WHERE areas.osm_relation_id = (item->>'osmRelationId')::bigint
            AND areas.street_length_meters > 0
            AND areas.streets_archived_at IS NULL
        )
        ORDER BY COALESCE((item->>'priority')::int, 0) DESC
        LIMIT ${limit ?? null}
        ON CONFLICT (osm_relation_id) DO UPDATE
        SET priority = GREATEST(city_import_queue.priority, EXCLUDED.priority),
            name = EXCLUDED.name
        RETURNING osm_relation_id
      `);
      return rows.length;
    },

    async claimNext() {
      return database.transaction(async (transaction) => {
        // One claimer at a time, so two of them cannot both see a free slot and take it.
        await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext('city_import_queue.claim'))`);
        // Timed-out serverless hops leave status=importing forever; surface them as failed so
        // claimNext can retry (or skip once attempts are exhausted).
        await transaction.execute(sql`
          UPDATE city_import_queue
          SET status = 'failed',
              last_error = coalesce(last_error, 'stale importing claim'),
              updated_at = now()
          WHERE status = 'importing'
            AND updated_at < now() - ${STALE_IMPORTING_INTERVAL}
        `);

        const rows = await transaction.execute<{
          osm_relation_id: string;
          name: string;
          status: string;
          attempts: number;
        }>(sql`
          UPDATE city_import_queue AS job
          SET status = 'importing', attempts = job.attempts + 1, updated_at = now(), last_error = NULL
          FROM (
            SELECT osm_relation_id
            FROM city_import_queue
            WHERE ${CLAIMABLE}
              AND ${MAY_RUN_NOW}
              AND (SELECT count(*) FROM city_import_queue WHERE status = 'importing') < ${MAX_CONCURRENT_IMPORTS}
            ORDER BY priority DESC, created_at
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          ) AS next
          WHERE job.osm_relation_id = next.osm_relation_id
          RETURNING job.osm_relation_id, job.name, job.status, job.attempts
        `);

        const job = rows[0];
        if (!job) return null;
        return {
          osmRelationId: Number(job.osm_relation_id),
          name: job.name,
          status: "importing" as const,
          attempts: job.attempts,
        };
      });
    },

    async complete(osmRelationId) {
      await database.execute(sql`DELETE FROM city_import_queue WHERE osm_relation_id = ${osmRelationId}`);
    },

    async release(osmRelationId) {
      await database.execute(sql`
        UPDATE city_import_queue
        SET status = 'pending', attempts = 0, last_error = NULL, updated_at = now()
        WHERE osm_relation_id = ${osmRelationId}
      `);
    },

    async reviveStalled(userId) {
      const runners = userId ? sql`WHERE user_id = ${userId}` : sql``;
      const rows = await database.execute(sql`
        UPDATE city_import_queue AS job
        SET status = 'pending',
            attempts = CASE WHEN job.attempts >= ${MAX_ATTEMPTS} THEN 0 ELSE job.attempts END,
            updated_at = now()
        WHERE job.osm_relation_id IN (SELECT osm_relation_id FROM user_cities ${runners})
          AND job.updated_at < now() - ${STALLED_INTERVAL}
          AND (job.attempts < ${MAX_ATTEMPTS} OR job.updated_at < now() - ${EXHAUSTED_REST_INTERVAL})
        RETURNING job.osm_relation_id
      `);
      return rows.length > 0;
    },

    async fail(osmRelationId, error) {
      await database.execute(sql`
        UPDATE city_import_queue
        SET status = 'failed', last_error = ${error}, updated_at = now()
        WHERE osm_relation_id = ${osmRelationId}
      `);
    },

    async hasWork() {
      const [row] = await database.execute<{ remaining: number }>(sql`
        SELECT count(*)::int AS remaining
        FROM city_import_queue
        WHERE ${CLAIMABLE} AND ${MAY_RUN_NOW}
      `);
      return (row?.remaining ?? 0) > 0;
    },
    async hasImportRunning() {
      const [row] = await database.execute<{ running: boolean }>(sql`
        SELECT EXISTS(
          SELECT 1 FROM city_import_queue
          WHERE status = 'importing' AND updated_at >= now() - ${STALE_IMPORTING_INTERVAL}
        ) AS running
      `);
      return Boolean(row?.running);
    },
    async hasImportSlot() {
      const [row] = await database.execute<{ running: number }>(sql`
        SELECT count(*)::int AS running FROM city_import_queue
        WHERE status = 'importing' AND updated_at >= now() - ${STALE_IMPORTING_INTERVAL}
      `);
      return (row?.running ?? 0) < MAX_CONCURRENT_IMPORTS;
    },
    async hasWorkForUser(userId) {
      const [row] = await database.execute<{ remaining: number }>(sql`
        SELECT count(*)::int AS remaining
        FROM city_import_queue
        JOIN user_cities
          ON user_cities.osm_relation_id = city_import_queue.osm_relation_id
         AND user_cities.user_id = ${userId}
        WHERE (city_import_queue.status = 'pending'
           OR (city_import_queue.status = 'failed' AND city_import_queue.attempts < ${MAX_ATTEMPTS}))
          -- Only work claimNext would take now: a held-back job made the cities hop start imports that claimed nothing.
          AND ${MAY_RUN_NOW}
      `);
      return (row?.remaining ?? 0) > 0;
    },

    async countWorkForUser(userId) {
      const [row] = await database.execute<{ queued: number }>(sql`
        SELECT count(*)::int AS queued
        FROM city_import_queue
        JOIN user_cities
          ON user_cities.osm_relation_id = city_import_queue.osm_relation_id
         AND user_cities.user_id = ${userId}
        WHERE city_import_queue.status IN ('pending', 'importing')
           OR (city_import_queue.status = 'failed' AND city_import_queue.attempts < ${MAX_ATTEMPTS})
      `);
      return row?.queued ?? 0;
    },

    async listRunnersHeldBack(maxQueued, limit) {
      const rows = await database.execute<{ user_id: string }>(sql`
        SELECT linked.user_id
        FROM user_cities AS linked
        LEFT JOIN areas ON areas.osm_relation_id = linked.osm_relation_id
        LEFT JOIN city_import_queue AS job ON job.osm_relation_id = linked.osm_relation_id
        GROUP BY linked.user_id
        HAVING bool_or(
                 job.osm_relation_id IS NULL
                 AND (areas.osm_relation_id IS NULL OR areas.streets_archived_at IS NOT NULL)
               )
           AND count(*) FILTER (
                 WHERE job.status IN ('pending', 'importing')
                    OR (job.status = 'failed' AND job.attempts < ${MAX_ATTEMPTS})
               ) < ${maxQueued}
        ORDER BY linked.user_id
        LIMIT ${limit}
      `);
      return rows.map((row) => row.user_id);
    },
  };
}

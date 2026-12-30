import { sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";

export type StravaHealth = {
  /** Start of the latest run Strava brought within a day, after its runner linked Strava: sync was alive then. */
  lastPromptRunAt: Date | null;
  /** When the first runner still linked did so; null when nobody is. */
  firstLinkedAt: Date | null;
  /** Runners linked before `linkedBefore` whose first import never ended, but for those who refused access themselves. */
  stuckImports: number;
  /** Who ran last with Strava: the likeliest to have a grant that works. */
  latestRunnerId: string | null;
};

export type StravaHealthRepository = { read: (linkedBefore: Date) => Promise<StravaHealth> };

type Row = {
  last_prompt_run_at: string | Date | null;
  first_linked_at: string | Date | null;
  stuck_imports: number;
  latest_runner_id: string | null;
};

const toDate = (value: string | Date | null) => (value === null ? null : new Date(value));

export function createStravaHealthRepository(database: Database): StravaHealthRepository {
  return {
    async read(linkedBefore) {
      const [row] = await database.execute<Row>(sql`
        SELECT
          (SELECT max(a.start_date) FROM activities a JOIN strava_accounts s ON s.user_id = a.user_id
            WHERE a.source = 'strava' AND a.start_date > s.created_at
              AND a.created_at < a.start_date + interval '1 day') AS last_prompt_run_at,
          (SELECT min(created_at) FROM strava_accounts) AS first_linked_at,
          (SELECT count(*)::int FROM strava_accounts
            WHERE last_synced_at IS NULL AND activity_access_denied_at IS NULL
              AND created_at < ${linkedBefore.toISOString()}::timestamptz) AS stuck_imports,
          (SELECT a.user_id FROM activities a JOIN strava_accounts s ON s.user_id = a.user_id
            WHERE a.source = 'strava' ORDER BY a.start_date DESC LIMIT 1) AS latest_runner_id
      `);
      return {
        lastPromptRunAt: toDate(row?.last_prompt_run_at ?? null),
        firstLinkedAt: toDate(row?.first_linked_at ?? null),
        stuckImports: row?.stuck_imports ?? 0,
        latestRunnerId: row?.latest_runner_id ?? null,
      };
    },
  };
}

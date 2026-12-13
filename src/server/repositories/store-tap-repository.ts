import { sql } from "drizzle-orm";

import type { StoreTap, StoreTapCount } from "@/lib/store-tap";
import type { Database } from "@/server/db/client";

export type StoreTapRepository = {
  /** Adds one to the counter of that page and language for the UTC day of `at`. */
  count: (tap: StoreTap, at: Date) => Promise<void>;
  /** Taps per page over the 7 and the 28 UTC days ending on the day of `at`, the busiest page first. */
  recentBySource: (at: Date) => Promise<StoreTapCount[]>;
};

export function createStoreTapRepository(database: Database): StoreTapRepository {
  return {
    async count({ source, locale }, at) {
      await database.execute(sql`
        INSERT INTO store_taps (day, source, locale, taps)
        VALUES ((${at.toISOString()}::timestamptz AT TIME ZONE 'UTC')::date, ${source}, ${locale}, 1)
        ON CONFLICT (day, source, locale) DO UPDATE SET taps = store_taps.taps + 1
      `);
    },

    async recentBySource(at) {
      const today = sql`(${at.toISOString()}::timestamptz AT TIME ZONE 'UTC')::date`;
      const rows = await database.execute<{ source: string; last_7_days: number; last_28_days: number }>(sql`
        SELECT source,
               coalesce(sum(taps) FILTER (WHERE day > ${today} - 7), 0)::int AS last_7_days,
               sum(taps)::int AS last_28_days
        FROM store_taps
        WHERE day > ${today} - 28 AND day <= ${today}
        GROUP BY source
        ORDER BY last_28_days DESC, source
      `);
      return rows.map((row) => ({ source: row.source, last7Days: row.last_7_days, last28Days: row.last_28_days }));
    },
  };
}

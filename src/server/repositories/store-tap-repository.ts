import { sql } from "drizzle-orm";

import type { StoreTap } from "@/lib/store-tap";
import type { Database } from "@/server/db/client";

export type StoreTapRepository = {
  /** Adds one to the counter of that page and language for the UTC day of `at`. */
  count: (tap: StoreTap, at: Date) => Promise<void>;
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
  };
}

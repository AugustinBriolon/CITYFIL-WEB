import { sql } from "drizzle-orm";

import type { Database } from "@/server/db/client";

/** Attempts older than this are never counted again: deleted as new ones come in. */
const KEEP_ATTEMPTS = sql`interval '2 days'`;

export type ReviewAccessRepository = {
  /** Failed review sign-ins since `since`, from one client when `clientKey` is given, from anyone otherwise. */
  countFailures: (since: Date, clientKey?: string) => Promise<number>;
  /**
   * Records an attempt as a wrong code before it is counted or compared, so attempts arriving together each see the
   * others. Returns its id, to settle it with `succeed` or take it back with `forget`.
   */
  begin: (clientKey: string) => Promise<number>;
  succeed: (attemptId: number) => Promise<void>;
  /** For an attempt refused before its code was compared: it was no guess. */
  forget: (attemptId: number) => Promise<void>;
};

export function createReviewAccessRepository(database: Database): ReviewAccessRepository {
  return {
    async countFailures(since, clientKey) {
      const [row] = await database.execute<{ failures: number }>(sql`
        SELECT count(*)::int AS failures
        FROM review_access_attempts
        WHERE NOT succeeded
          AND attempted_at >= ${since.toISOString()}::timestamptz
          ${clientKey ? sql`AND client_key = ${clientKey}` : sql``}
      `);
      return row?.failures ?? 0;
    },

    async begin(clientKey) {
      const [row] = await database.execute<{ id: number }>(sql`
        INSERT INTO review_access_attempts (client_key, succeeded) VALUES (${clientKey}, false) RETURNING id
      `);
      await database.execute(sql`DELETE FROM review_access_attempts WHERE attempted_at < now() - ${KEEP_ATTEMPTS}`);
      return Number(row!.id);
    },

    async succeed(attemptId) {
      await database.execute(sql`UPDATE review_access_attempts SET succeeded = true WHERE id = ${attemptId}`);
    },

    async forget(attemptId) {
      await database.execute(sql`DELETE FROM review_access_attempts WHERE id = ${attemptId}`);
    },
  };
}

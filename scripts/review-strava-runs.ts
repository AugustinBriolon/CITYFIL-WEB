import { createTokenCipher } from "../src/server/crypto/token-cipher";
import { createDatabase } from "../src/server/db/client";
import { stravaAccounts } from "../src/server/db/schema";
import { createActivityRepository } from "../src/server/repositories/activity-repository";
import { createStravaAccountRepository } from "../src/server/repositories/strava-account-repository";
import { createStravaReviewService } from "../src/server/services/strava-review-service";
import { createStravaTokenService } from "../src/server/services/strava-token-service";
import { createStravaClient } from "../src/server/strava/strava-client";

/**
 * Asks Strava for every connected runner's history again and prints how many of their runs it still confirms, and what
 * it cost. Deletes and changes no run; only an expired Strava token is renewed, as any sync does.
 *
 * Usage: pnpm exec tsx --env-file=.env.prod scripts/review-strava-runs.ts
 */
async function main() {
  const { DATABASE_URL, STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY } = process.env;
  if (!DATABASE_URL || !STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !TOKEN_ENCRYPTION_KEY) {
    throw new Error("DATABASE_URL, STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY are required");
  }
  const database = createDatabase(DATABASE_URL);
  const accounts = createStravaAccountRepository(database);
  const strava = createStravaClient({ clientId: STRAVA_CLIENT_ID, clientSecret: STRAVA_CLIENT_SECRET });
  const cipher = createTokenCipher(TOKEN_ENCRYPTION_KEY);
  const tokens = createStravaTokenService({ accounts, strava, cipher, now: () => new Date() });
  const reviews = createStravaReviewService({ activities: createActivityRepository(database), strava, tokens });
  let requests = 0;
  try {
    for (const account of await database.select().from(stravaAccounts)) {
      const startedAt = Date.now();
      const runner = account.userId.slice(0, 8);
      try {
        const review = await reviews.review(account);
        requests += review.requests;
        console.log(
          `${runner}: ${review.confirmed.length} confirmed, ${review.edited.length} edited, ` +
            `${review.missing.length} missing, ${review.requests} requests, ${Date.now() - startedAt} ms`,
        );
      } catch (error) {
        console.log(`${runner}: not read, ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.log(`${requests} Strava requests in all`);
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

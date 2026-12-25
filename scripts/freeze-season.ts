import { createDatabase } from "../src/server/db/client";
import { createConquestRepository } from "../src/server/repositories/conquest-repository";
import { createCoverageRepository } from "../src/server/repositories/coverage-repository";
import { createRunnerStatsRepository } from "../src/server/repositories/runner-stats-repository";
import { createUserRepository } from "../src/server/repositories/user-repository";
import { createRunnerBoardService } from "../src/server/services/runner-board-service";

/**
 * Freezes one finished month of the season board, for months the cron missed:
 * `tsx --env-file=.env.local scripts/freeze-season.ts 2026-11`. A month already final is left as it is.
 */
async function main() {
  const seasonId = process.argv[2];
  const connectionUrl = process.env.DATABASE_URL;
  if (!seasonId) throw new Error("Usage: freeze-season.ts <YYYY-MM>");
  if (!connectionUrl) throw new Error("DATABASE_URL is not set");

  const database = createDatabase(connectionUrl);
  const service = createRunnerBoardService({
    users: createUserRepository(database),
    conquests: createConquestRepository(database),
    coverage: createCoverageRepository(database),
    runnerStats: createRunnerStatsRepository(database),
  });
  console.log(`${seasonId}: ${await service.freezeSeason(seasonId)} runners frozen`);
  await database.$client.end();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

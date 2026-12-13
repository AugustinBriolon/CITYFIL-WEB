import { createDatabase } from "../src/server/db/client";
import { createCoverageRepository } from "../src/server/repositories/coverage-repository";

/**
 * Rewrites `runner_city_coverage` (ADR 0059) for every runner from their matches, then lists any row that still
 * differs from them. Run it after changing the coverage rules, or after touching matches or twins by hand.
 * Safe to run again.
 *
 * Usage:
 *   pnpm coverage:refresh-city-coverage
 *   pnpm coverage:refresh-city-coverage --check   # only compare, write nothing
 */
async function main() {
  const connectionUrl = process.env.DATABASE_URL;
  if (!connectionUrl) throw new Error("DATABASE_URL is required");
  const coverage = createCoverageRepository(createDatabase(connectionUrl));

  if (!process.argv.includes("--check")) await coverage.refreshCityCoverage();
  const drift = await coverage.findCityCoverageDrift();
  for (const row of drift) {
    console.log(
      `${row.userId} city ${row.areaId}: stored ${row.storedMeters ?? "none"}, live ${row.liveMeters ?? "none"}`,
    );
  }
  console.log(drift.length === 0 ? "Stored city coverage matches the live figures" : `${drift.length} rows differ`);
  if (drift.length > 0) process.exitCode = 1;
}

main()
  .then(() => process.exit())
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

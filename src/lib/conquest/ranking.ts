export type RunnerCoverage = { userId: string; coveredMeters: number };

export type RankedRunner = { userId: string; rank: number; share: number };

/** `total` counts the ranked runners; `you`, with nothing run yet, comes after them and is not counted. */
export type RankingWindow<Ranked> = { top: Ranked[]; you: Ranked; total: number };

/** Highest score first; ties break on id so the order is stable between calls. */
export function rankDescending<Row extends { userId: string }>(
  rows: readonly Row[],
  score: (row: Row) => number,
): Array<Row & { rank: number }> {
  return [...rows]
    .sort((a, b) => score(b) - score(a) || a.userId.localeCompare(b.userId))
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

/**
 * The first `limit` ranked rows, the viewer's own row, and how many were ranked. A viewer who is not among them has run
 * nothing: `nothing` is their line, one place past the last (ADR 0101).
 */
export function windowAround<Ranked extends { userId: string; rank: number }>(
  ranked: readonly Ranked[],
  nothing: Omit<Ranked, "rank">,
  limit: number,
): RankingWindow<Ranked> {
  return {
    top: ranked.slice(0, limit),
    you: ranked.find((row) => row.userId === nothing.userId) ?? ({ ...nothing, rank: ranked.length + 1 } as Ranked),
    total: ranked.length,
  };
}

/** Runners ordered by share of the city covered; one who covered nothing is not ranked. */
export function rankRunners(runners: readonly RunnerCoverage[], totalMeters: number): RankedRunner[] {
  const shareOf = (coveredMeters: number) =>
    totalMeters > 0 ? Math.min(1, Math.max(0, coveredMeters / totalMeters)) : 0;
  return rankDescending(
    runners
      .map(({ userId, coveredMeters }) => ({ userId, share: shareOf(coveredMeters) }))
      .filter((runner) => runner.share > 0),
    (runner) => runner.share,
  );
}

/** The first `limit` runners of a city plus the viewer, ranked with their own coverage when they have no row. */
export function rankingWindow(
  runners: readonly RunnerCoverage[],
  viewer: RunnerCoverage,
  totalMeters: number,
  limit: number,
): RankingWindow<RankedRunner> {
  const everyone = runners.some((runner) => runner.userId === viewer.userId) ? runners : [...runners, viewer];
  return windowAround(rankRunners(everyone, totalMeters), { userId: viewer.userId, share: 0 }, limit);
}

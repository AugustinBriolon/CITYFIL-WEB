/**
 * Batches matched side by side. Each takes its own runs (`FOR UPDATE SKIP LOCKED`) and a runner's city totals are
 * written by one batch at a time, each seeing what the ones before it stored (ADR 0083). Three leave two of the
 * pool's five connections to everything else.
 */
export const MATCH_LANES = 3;

/**
 * Runs `matchBatch` in `lanes` at once until one finds nothing left or `maxBatches` were started, and returns how
 * many runs were matched.
 */
export async function matchInLanes(
  matchBatch: () => Promise<number>,
  maxBatches: number,
  lanes = MATCH_LANES,
): Promise<number> {
  let started = 0;
  let matched = 0;
  const lane = async () => {
    while (started < maxBatches) {
      started += 1;
      const count = await matchBatch();
      if (count === 0) return;
      matched += count;
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
  return matched;
}

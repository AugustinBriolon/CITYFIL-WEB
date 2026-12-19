/**
 * Seeded property checks: run `check` on `runs` generated cases and report the seed of the first failure, so
 * `PROPERTY_SEED=<seed> pnpm test <file>` replays it. `PROPERTY_RUNS` scales every property up for a deep run:
 * `PROPERTY_RUNS=10 pnpm exec vitest run --project unit property --testTimeout=120000`.
 * shortcut: no shrinking, so a failing case is reported as generated; move to fast-check once it can be installed.
 */
export type Random = {
  /** Uniform in [0, 1). */
  next(): number;
  int(min: number, max: number): number;
  float(min: number, max: number): number;
  bool(probability?: number): boolean;
  pick<T>(items: readonly T[]): T;
};

export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  // mulberry32: tiny, fast, and good enough to spread test cases.
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    float: (min, max) => min + next() * (max - min),
    bool: (probability = 0.5) => next() < probability,
    pick: (items) => items[Math.floor(next() * items.length)]!,
  };
}

const scale = Number(process.env.PROPERTY_RUNS ?? 1);
const fixedSeed = process.env.PROPERTY_SEED == null ? null : Number(process.env.PROPERTY_SEED);

/** The seeds a property runs: 1..runs, scaled by `PROPERTY_RUNS`, or the one `PROPERTY_SEED` names. */
function seedsFor(runs: number): number[] {
  return fixedSeed == null ? Array.from({ length: Math.ceil(runs * scale) }, (_, index) => index + 1) : [fixedSeed];
}

/** Runs `check` on `runs` cases drawn by `generate`; throws with the seed and the case on the first failure. */
export function forAll<T>(runs: number, generate: (random: Random) => T, check: (value: T) => void): void {
  for (const seed of seedsFor(runs)) {
    const value = generate(seededRandom(seed));
    try {
      check(value);
    } catch (error) {
      const shown = JSON.stringify(value, null, 0);
      throw new Error(
        `Property failed for PROPERTY_SEED=${seed}: ${(error as Error).message}\ncase: ${shown.slice(0, 2_000)}`,
        { cause: error },
      );
    }
  }
}

/** {@link forAll} for checks that wait, such as a burst of requests against the test database. Cases run one by one. */
export async function forAllAsync<T>(
  runs: number,
  generate: (random: Random) => T,
  check: (value: T) => Promise<void>,
): Promise<void> {
  for (const seed of seedsFor(runs)) {
    const value = generate(seededRandom(seed));
    try {
      await check(value);
    } catch (error) {
      throw new Error(
        `Property failed for PROPERTY_SEED=${seed}: ${(error as Error).message}\ncase: ${JSON.stringify(value)}`,
        {
          cause: error,
        },
      );
    }
  }
}

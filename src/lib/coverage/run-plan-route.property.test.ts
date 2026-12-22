import type { Position } from "geojson";
import { describe, expect, it } from "vitest";

import { forAll, type Random } from "@tests/property";

import { savedRoutePlanSchema } from "../routes/saved-route";
import {
  buildRunPlanRoute,
  distanceMeters,
  estimateFinishMeters,
  MAX_STRAIGHT_LINK_METERS,
  junctionsPassedAgain,
  planOuting,
  runPlanRouteToGeoJson,
  type PlanSegment,
  type RunPlanRoute,
} from "./run-plan-route";

/**
 * Properties of the run planner, each tied to the fixes that broke it. Cases are random street grids: blocks of
 * about 100 m, some streets missing, some already run, some unnamed, some footways, sometimes a bend in a street.
 */

const LNG_STEP = 0.00135; // ≈ 100 m at lat 48
const LAT_STEP = 0.0009; // ≈ 100 m

type PlanCase = {
  streets: PlanSegment[];
  budgetMeters: number;
  loop: boolean;
  salt: number;
  start?: Position;
};

function lineLength(coordinates: Position[]): number {
  let length = 0;
  for (let index = 1; index < coordinates.length; index++) {
    length += distanceMeters(coordinates[index - 1]!, coordinates[index]!);
  }
  return length;
}

function grid(random: Random): PlanSegment[] {
  const columns = random.int(2, 9);
  const rows = random.int(1, 7);
  const coveredShare = random.float(0, 1);
  const node = (column: number, row: number): Position => [2 + column * LNG_STEP, 48 + row * LAT_STEP];
  const streets: PlanSegment[] = [];
  const add = (from: Position, to: Position) => {
    if (random.bool(0.12)) return;
    // A street with a bend in the middle: one more vertex, not a junction.
    const coordinates = random.bool(0.2)
      ? [from, [(from[0]! + to[0]!) / 2 + LNG_STEP * 0.05, (from[1]! + to[1]!) / 2 + LAT_STEP * 0.05], to]
      : [from, to];
    streets.push({
      id: streets.length + 1,
      coordinates,
      lengthMeters: lineLength(coordinates),
      covered: random.bool(coveredShare),
      countsForCoverage: !random.bool(0.08),
      name: random.bool(0.2) ? null : `Rue ${streets.length + 1}`,
    });
  };
  for (let column = 0; column <= columns; column++) {
    for (let row = 0; row <= rows; row++) {
      if (column < columns) add(node(column, row), node(column + 1, row));
      if (row < rows) add(node(column, row), node(column, row + 1));
    }
  }
  return streets;
}

function planCase(random: Random): PlanCase {
  const streets = grid(random);
  const anchored = random.bool(0.5) && streets.length > 0;
  const near = anchored ? random.pick(streets).coordinates[0]! : null;
  return {
    streets,
    budgetMeters: random.pick([500, 1_000, 2_000, 3_000, 5_000, 8_000, 12_000]),
    loop: random.bool(),
    salt: random.int(0, 20),
    // Standing on the pavement, a few metres from a junction.
    start: near ? [near[0]! + random.float(-1, 1) * 0.0003, near[1]! + random.float(-1, 1) * 0.0002] : undefined,
  };
}

function plan({ streets, ...options }: PlanCase): RunPlanRoute {
  return buildRunPlanRoute(streets, options);
}

function unfinishedMeters(streets: PlanSegment[]): number {
  return streets
    .filter((street) => !street.covered && street.countsForCoverage !== false)
    .reduce((sum, street) => sum + street.lengthMeters, 0);
}

/** Every step of the path runs along a street, apart from the link between the athlete and the network. */
function offStreetSteps(route: RunPlanRoute, streets: PlanSegment[], anchored: boolean): string[] {
  const key = (a: Position, b: Position) =>
    `${a[0]!.toFixed(7)},${a[1]!.toFixed(7)}>${b[0]!.toFixed(7)},${b[1]!.toFixed(7)}`;
  const edges = new Set<string>();
  for (const street of streets) {
    for (let index = 1; index < street.coordinates.length; index++) {
      const a = street.coordinates[index - 1]!;
      const b = street.coordinates[index]!;
      edges.add(key(a, b)).add(key(b, a));
    }
  }
  const path = route.coordinates;
  const bad: string[] = [];
  for (let index = 1; index < path.length; index++) {
    const a = path[index - 1]!;
    const b = path[index]!;
    const step = distanceMeters(a, b);
    if (step <= 1 || edges.has(key(a, b))) continue;
    const isLink = anchored && (index === 1 || index === path.length - 1);
    if (isLink && step <= MAX_STRAIGHT_LINK_METERS) continue;
    bad.push(`step ${index}: ${step.toFixed(1)} m`);
  }
  return bad;
}

const RUNS = 120;

// Each property plans a hundred cities: 1 to 2 s here, three times that on a CI runner, past vitest's 5 s default.
describe("run planner properties", { timeout: 30_000 }, () => {
  // bd7bc32 (no straight link to the city), cba9503 (junctions only where streets meet), 9059d94 (GPS approach),
  // 913f7ff (start and finish on the street), 2eefb7a (gaps kept), c86a88d (reach the city along streets).
  it("walks only along streets, plus at most a short link from the athlete", () => {
    forAll(RUNS, planCase, (input) => {
      const route = plan(input);
      expect(offStreetSteps(route, input.streets, input.start != null)).toEqual([]);
    });
  });

  // 913f7ff: an anchored plan starts where the athlete stands or on the pavement next to them.
  it("starts within a straight link of the athlete when anchored", () => {
    forAll(RUNS, planCase, (input) => {
      if (!input.start) return;
      const route = plan(input);
      if (route.coordinates.length < 2) return;
      expect(distanceMeters(route.coordinates[0]!, input.start)).toBeLessThanOrEqual(MAX_STRAIGHT_LINK_METERS);
    });
  });

  // cd69225, a017e0d, 67210bb, 7855d03: the length shown is the line drawn plus the way to and from the athlete,
  // which the line leaves out so it never ends inside a block (closeOnAnchor).
  it("reports the length of the path it draws plus the athlete's approach", () => {
    forAll(RUNS, planCase, (input) => {
      const route = plan(input);
      expect(route.pathMeters).toBeCloseTo(lineLength(route.coordinates) + route.jumpMeters, -1);
    });
  });

  // 4cd1553 (a boundary street once), bd7bc32 (twin carriageways as one), e405109: no metre credited twice.
  it("never credits more new metres than the path or the city holds", () => {
    forAll(RUNS, planCase, (input) => {
      const route = plan(input);
      expect(route.uncoveredMeters).toBeGreaterThanOrEqual(0);
      expect(route.uncoveredMeters).toBeLessThanOrEqual(route.pathMeters + 1);
      expect(route.uncoveredMeters).toBeLessThanOrEqual(unfinishedMeters(input.streets) + 1);
    });
  });

  // 01caa95, 1b18cf8, 307ea68: a loop comes home.
  it("ends a loop where it started", () => {
    forAll(RUNS, planCase, (input) => {
      if (!input.loop) return;
      const route = plan(input);
      if (route.coordinates.length < 2) return;
      expect(route.coordinates.at(-1)).toEqual(route.coordinates[0]);
    });
  });

  // Turn guidance sits on the path's own vertices (RunPlanManeuver.index) and ends with the arrival.
  it("places every turn on the path, in order, ending with the arrival", () => {
    forAll(RUNS, planCase, (input) => {
      const route = plan(input);
      if (route.coordinates.length < 2) return;
      const indexes = route.maneuvers.map((maneuver) => maneuver.index);
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
      expect(new Set(indexes).size).toBe(indexes.length);
      expect(indexes.every((index) => index > 0 && index < route.coordinates.length)).toBe(true);
      expect(route.maneuvers.at(-1)).toMatchObject({ type: "arrive", index: route.coordinates.length - 1 });
    });
  });

  // RunPlanRouteOptions.salt: same salt, same route.
  it("plans the same route twice for the same input", () => {
    forAll(RUNS / 2, planCase, (input) => {
      expect(plan(input)).toEqual(plan(input));
    });
  });

  // 01caa95, 2d89595: "finished" and the point of finishing agree.
  it("gives a finishing point exactly when it covers every unfinished street", () => {
    forAll(RUNS, planCase, (input) => {
      const route = plan(input);
      expect(route.completeAtMeters != null).toBe(route.coversAll);
      if (route.completeAtMeters != null) {
        expect(route.completeAtMeters).toBeLessThanOrEqual(route.pathMeters + 1);
        expect(route.uncoveredMeters).toBeCloseTo(unfinishedMeters(input.streets), -1);
      }
    });
  });

  // a91e094 (accept a plan as the planner answers it), 0a54523 (turns onto unnamed streets), 99ee281 (size bound).
  it("answers plans the saved-route schema accepts", () => {
    forAll(RUNS, planCase, (input) => {
      const route = plan(input);
      if (route.coordinates.length < 2) return;
      const saved = { streets: runPlanRouteToGeoJson(route, 1), maneuvers: route.maneuvers };
      expect(savedRoutePlanSchema.safeParse(saved).error?.issues ?? []).toEqual([]);
    });
  });

  // 01caa95, 2d89595, 1b18cf8: estimateFinishMeters promises that any budget at or above it finishes the city.
  it("finishes the city one way with the budget its own finish estimate gives, whatever the salt", () => {
    forAll(RUNS / 2, planCase, ({ streets, start, salt }) => {
      const estimate = estimateFinishMeters(streets, start, false);
      if (estimate == null || estimate === 0) return;
      const { route } = planOuting(streets, { budgetMeters: Math.ceil(estimate), start, loop: false, salt });
      expect(route.coversAll).toBe(true);
    });
  });

  // A loop planned at its own finish estimate used to stop short (seed 82; about 1 loop in 40 after Regenerate).
  it("finishes the city in a loop with the budget its own finish estimate gives", () => {
    forAll(RUNS, planCase, ({ streets, start, salt }) => {
      const estimate = estimateFinishMeters(streets, start, true);
      if (estimate == null || estimate === 0) return;
      const { route } = planOuting(streets, { budgetMeters: Math.ceil(estimate), start, loop: true, salt });
      expect(route.coversAll).toBe(true);
    });
  });

  // Found by this suite: a one-way finish estimate longer than the loop that also finishes (52 cities in 400).
  it("never estimates a one-way finish longer than a finishing loop", () => {
    forAll(RUNS / 2, planCase, ({ streets, start }) => {
      const oneWay = estimateFinishMeters(streets, start, false);
      const loop = estimateFinishMeters(streets, start, true);
      if (loop == null) return;
      expect(oneWay).not.toBeNull();
      expect(oneWay!).toBeLessThanOrEqual(loop + 1);
    });
  });

  // Found by this suite: once a budget finishes the city, every larger budget does too.
  it("keeps finishing the city as the budget grows", () => {
    forAll(RUNS / 4, planCase, (input) => {
      let finished = false;
      for (const budgetMeters of [1_000, 2_000, 3_000, 5_000, 8_000, 12_000]) {
        const { route } = planOuting(input.streets, { ...input, budgetMeters });
        if (finished) expect(route.coversAll).toBe(true);
        finished = route.coversAll;
      }
    });
  });

  // ADR 0080: a longer ask never gets an outing that is both shorter and conquers less (24 of 1,192 loop cities
  // did before smaller asks were tried for an outing that falls short).
  it("never answers a longer ask with a shorter outing that conquers clearly less", { timeout: 60_000 }, () => {
    forAll(RUNS * 2, planCase, (input) => {
      if (!input.loop) return;
      const plans = [1_000, 2_000, 3_000, 5_000, 8_000, 12_000].map(
        (budgetMeters) => planOuting(input.streets, { ...input, budgetMeters }).route,
      );
      for (const [longer, big] of plans.entries()) {
        for (const small of plans.slice(0, longer)) {
          // Rings are found by trying: 2 towns of 189 still give a longer ask 100 to 200 m less of new street.
          // A shorter loop that conquers more by meeting itself more is not a better answer (ADR 0099).
          const isAsClean = junctionsPassedAgain(small) <= junctionsPassedAgain(big);
          const dominated =
            isAsClean && big.pathMeters <= small.pathMeters + 1 && big.uncoveredMeters < small.uncoveredMeters * 0.95;
          expect(dominated).toBe(false);
        }
      }
    });
  });

  // Still open: a longer outing can conquer fewer new metres than a shorter one while running further. Rarer since loops
  // are grown block by block (ADR 0097), but each ask still starts from small loops of its own.
  // Flips to passing once a longer budget can never conquer less.
  it.fails("never conquers fewer new metres for a longer outing", () => {
    forAll(RUNS * 4, planCase, (input) => {
      const conquered = [1_000, 2_000, 3_000, 5_000, 8_000, 12_000].map(
        (budgetMeters) => planOuting(input.streets, { ...input, budgetMeters }).route.uncoveredMeters,
      );
      for (let index = 1; index < conquered.length; index++) {
        expect(conquered[index]!).toBeGreaterThanOrEqual(conquered[index - 1]! - 1);
      }
    });
  });

  // Budget respected: an outing that does not finish the city stays within a fifth of the length asked. Only from
  // 1 km: the apps offer 2 to 30 km, and below a block's loop the shortest loop there is can be twice the ask.
  it("keeps an unfinished outing near the length asked", () => {
    forAll(RUNS, planCase, (input) => {
      if (input.budgetMeters < 1_000) return;
      const { route } = planOuting(input.streets, input);
      if (!route.coversAll) expect(route.pathMeters).toBeLessThanOrEqual(input.budgetMeters * 1.2);
    });
  });

  it("never estimates less than the unfinished metres it has to run", () => {
    forAll(RUNS / 2, planCase, ({ streets, start, loop }) => {
      const estimate = estimateFinishMeters(streets, start, loop);
      if (estimate != null) expect(estimate).toBeGreaterThanOrEqual(unfinishedMeters(streets) - 1);
    });
  });

  // 24c39e5 (loops within seconds), 55ce553 (seed ranking quadratic): a block grid plans in well under a second.
  it("plans a grid quickly", () => {
    forAll(RUNS / 4, planCase, (input) => {
      const started = performance.now();
      planOuting(input.streets, input);
      expect(performance.now() - started).toBeLessThan(1_000);
    });
  });
});

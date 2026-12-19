# 78. Guard fixed bugs with seeded property tests

Date: 2026-12-19

## Status

Accepted.

## Context

About 40 fixes in `src/lib` were each covered by one hand-picked example: the run planner alone took 25+ fixes
(straight links into blocks, twin carriageways counted twice, loops not coming home, plans the saved-route schema
refused). One example proves the case it names; the next city shape breaks the same rule again.

## Decision

- Each fixed rule of pure code is stated as a property and checked on generated cases: `forAll(runs, generate,
check)` in `tests/property.ts`, a seeded generator (mulberry32) with no dependency. Planner properties sit in
  `src/lib/coverage/run-plan-route.property.test.ts` on random block grids; the other modules' in
  `src/lib/fixed-bugs.property.test.ts`. Each property names the fix commits it guards.
- Cases are numbered seeds, so every run checks the same cases and CI stays deterministic. A failure prints its seed;
  `PROPERTY_SEED=<n>` replays it, `PROPERTY_RUNS=<k>` multiplies every property's cases for a deep run.
- A property that finds a real bug the fix of which would change behaviour is kept as `it.fails` with the
  counterexample in its comment, so it flips red the day the bug is fixed and the marker is removed.
- Each property was checked against its fix reverted: a property that still passes without the fix is rewritten.

## Options considered

### Option A — Own seeded harness (chosen)

Fifty lines, no dependency, reproducible. No shrinking: a failure shows the case as generated, which on block grids
of at most 10 × 8 is small enough to read.

### Option B — fast-check

Shrinking and richer generators. The package registry configured on the development machine was unreachable when
this was written; move to it when it can be installed, keeping the properties as they are.

### Option C — More examples per fix

Cheaper to write, but each example only covers the shape its author thought of.

## Consequences

- Unit suite: +28 property tests, about 4 s.
- First counterexample: `estimateFinishMeters` promised that any budget at or above it finishes the city, but a loop
  planned at that budget sometimes stopped short (seed 82; about 1 loop in 40 once Regenerate changed the salt): the
  estimate measured the loop planner at the longest budget, a walk `planOuting` never tried. `planOuting` now falls
  back to that exact walk when its own plans do not finish and the budget covers it.
- Implicit planner invariants were probed the same way. Hold: a budget that finishes keeps finishing as it grows; a
  finish estimate is never below the unfinished metres; an unfinished outing from 1 km stays within 1.2 times the ask.
  Broken and fixed: the one-way finish estimate exceeded the finishing loop in 52 cities of 400, although a loop is a
  one-way walk too; it now takes the shorter. Broken and pinned (`it.fails`): a longer budget can conquer fewer new
  metres (6 cities in 400). Host redirects are proven loop-free by exhaustion over every host, page and setting.
- Server rules that depend on the database or concurrency (limits under parallel saves, token refresh races) are not
  covered: they need integration tests.

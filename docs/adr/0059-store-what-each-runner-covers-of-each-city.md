# 59. Store what each runner covers of each city

Date: 2026-12-13

## Status

Accepted

## Context

What a runner covers of each city was counted again on every read, from `activity_street_segments`, its twins
(ADR 0023) and `street_segments`. Fifteen places read it: the mobile home (`/api/mobile/me`), the finish
estimate, the run plan, the conquest map, the city rankings and boards, the Strava webhook before and after a run.

Measured on production with 10 runners (2026-12-13):

- `listCityCoverage` for the runner with the most runs: about 150 ms.
- `listCityRankings` for a 40,000-segment city with 7 runners: about 200 ms, after two rewrites the same day
  brought it down from 2.5 s.

Both grow with the matches read: a runner's own for the first, every runner's in the city for the second. The
figures only change when matches change, which happens far less often than they are read.

Matches are written from eleven call sites of `matchPendingActivities` (sync, webhook, pipeline hops, city and
tile imports, street reports, scripts). Before this decision only two of them refreshed the derived figures of
ADR 0044, which left a runner's stats stale after their account was created again.

## Decision

We store the figures in `runner_city_coverage` (migration 0027): one row per runner and city with the covered
metres, with partial credit and strict. A runner with nothing matched in a city has no row.

- **One definition.** `cityCoverageOf` in the coverage repository is the only SQL that counts city coverage. It
  fills the table and it is what the table is checked against.
- **One write point.** `matchPendingActivities` rewrites the rows of the runners it just matched, inside its own
  transaction. Every caller is covered without knowing the table exists.
- **One writer per runner at a time.** The rewrite takes a transaction-level advisory lock per runner, in id
  order. Without it, two matches of the same runner could each store what they saw before the other committed.
- **Explicit refresh elsewhere.** `refreshCityCoverage` is called after the Strava webhook deletes a run and by
  the script that rebuilds twins.
- **Readers.** `listCityCoverage` and `listCityRankings` read the table. Names, totals, bounds and import status
  are still read live from `user_cities` and `areas`.
- **A way to prove it.** `findCityCoverageDrift` lists rows that differ from the live count, and
  `pnpm coverage:refresh-city-coverage` rebuilds everyone's rows then reports them (`--check` only compares).

The readers were switched in a second commit, after the table was filled on production and compared with the
live figures: 277 rows, no difference, by two formulations of the count.

## Options considered

### Option A — A table rewritten inside the match transaction (chosen)

- Pro: one write point covers the eleven callers; a new caller cannot forget it.
- Pro: the stored figures and the matches commit together.
- Pro: the count stays in one SQL definition, in TypeScript with the coverage rules.
- Con: each match batch pays the runner's count once more (about 150 ms per batch of 32 runs).
- Con: a run deleted outside matching needs an explicit refresh.

### Option B — Database triggers on `activity_street_segments`

- Pro: no write path can be missed, cascades included.
- Con: the credit rules (soft floor, hard threshold, twins) would be written a second time in PL/pgSQL.
- Con: row triggers fire once per match row, and a city import deletes them by tens of thousands.

### Option C — Refresh from each service after it matches

- Pro: no change to the repository.
- Con: eleven call sites to keep right; two were before this decision, and the figures went stale.

### Option D — A materialized view

- Pro: no table to keep in step by hand.
- Con: it is refreshed whole, for every runner, after each run of any of them.

## Consequences

### Positive

- City lists and rankings read a few indexed rows: their cost no longer grows with the matches of a runner or of
  a city.
- Rows go with the runner: the foreign key cascades on account deletion, which the deletion integration test
  checks for every table.
- Drift can be measured at any time instead of being discovered on a profile.

### Negative

- Changing `minCoveredShare` or `softCreditFloor` requires `pnpm coverage:refresh-city-coverage` at deploy: the
  stored figures were counted with the old rules.
- Any manual change to matches, twins or segments that is not followed by a rematch requires the same command.
- A new code path that deletes runs without matching must call `refreshCityCoverage`. The repository of
  activities does not do it itself.
- Matching a first history of 540 runs counts the runner's coverage 17 times instead of once.

### Neutral

- The table is derived data: it can be emptied and rebuilt with no loss.
- `areas` has no foreign key from the table, since a city's row is replaced on import.
- Map layers, plans and the season board still read matches directly.

## References

- [ADR 0013](0013-partial-street-coverage-credit.md)
- [ADR 0023](0023-twin-carriageways-credited-in-coverage.md)
- [ADR 0044](0044-global-ranking-on-unique-street-km-runner-profiles-and-badges.md)
- `src/server/repositories/coverage-repository.ts`, `drizzle/0027_runner_city_coverage.sql`

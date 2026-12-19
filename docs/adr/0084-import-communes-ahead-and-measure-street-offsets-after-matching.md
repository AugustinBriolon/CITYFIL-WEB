# 84. Import communes ahead of runners, and measure street offsets after matching

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0041](0041-import-every-commune-above-a-population.md) on how fast its communes are imported,
[ADR 0051](0051-flag-runners-whose-history-does-not-look-like-running.md) on when a run's street offset is measured,
and [ADR 0083](0083-match-a-runners-batches-side-by-side.md) on the size of a matching batch.

## Context

After ADR 0083 a new runner with 200 runs across four communes waited 15.8 to 18.4 s when the communes had no
streets yet (58 s before ADR 0081), and 2.1 s when they had. What is left in the first case is waiting on Nominatim
and Overpass, which no code here can shorten. Only communes imported before the runner arrives remove it.

Production had 1,185 communes with streets and 1,024 more queued by ADR 0041, imported 50 a day: twenty more days.

With the communes there, all of the 2.1 s is matching. Per batch of 32 runs: the corridor 268 ms, measuring the
streets in it 193 ms, storing the links 60 ms, the street offset 333 ms, the city totals 29 ms. The street offset is
a signal only the admin page reads (ADR 0051), and it took more than a third.

## Decision

- **The queued communes are imported now**, by hand, with `pnpm osm:import-queue --ignore-daily-cap`: one at a
  time, a second apart, from a machine outside the platform.
- **The street offset is measured after matching.** Matching marks a run `street_offset_pending`; the cities hop
  measures its runner's runs once the runner is notified, and the watchdog measures what other paths matched
  (bulk imports, webhooks, full traces), 64 runs at a time. Same statement, same streets: the same values.
- **The corridor is buffered without the geography casts**: `ST_Buffer(geography)` is a SQL function whose body is
  this statement, so the corridor is the same to the byte, a third faster.
- **Pieces of 128 corners instead of 64**: covered shares move by 2 × 10⁻¹⁰ at most, no street changes side.
- **Batches of 16 runs instead of 32**, 24 a hop and 8 after a city's import: the first ones commit sooner, as
  many runs per hop.

## Results

Same scenario and measure as ADR 0082 and 0083, on the local Docker database. The 48,596 run-to-street links and
their shares to the sixth decimal are the same (one hash over all of them), and so are the street offsets once
measured (one hash over all of them).

| Communes already imported  | ADR 0083 | After          | Against 58 s before ADR 0081 |
| -------------------------- | -------- | -------------- | ---------------------------- |
| Whole import, until notify | 2.1 s    | 1.15 to 2.06 s | 28 to 50 times faster        |
| First streets committed    | ≈ 0.9 s  | 0.27 to 0.68 s | 57 to 140 times (from 39 s)  |
| Street offsets, after      | in it    | 0.9 to 1.4 s   | the runner does not wait     |

The spread comes from a production import running on the same machine during the later measures.

## Options considered

- **The nearest street searched among those near the run** instead of the index's nearest: the same medians, ten
  times slower.
- **Five matching lanes**: 0.98 s against 1.25 s, but the five connections of the pool, shared by the whole site.
- **Every French commune**: about 35,000, mostly villages; tens of gigabytes. The queued tier first.

## Consequences

- A hundred times faster for a runner whose communes are imported, measured as the first streets on their map; about
  fifty times for the whole import. What is left is processor time in PostGIS, about 15 ms per run.
- A runner whose communes are not imported yet still waits on Nominatim and Overpass: 16 to 24 s.
- The cheat signal of a run comes up to a watchdog tick later.
- Production has fewer processors than this machine and scales down to a quarter of one: expect slower figures there.
- Migration 0033 adds `activities.street_offset_pending` and a partial index; existing runs are already measured.

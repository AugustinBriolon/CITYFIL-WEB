# 83. Match a runner's batches side by side

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0082](0082-match-a-new-runners-runs-once-and-ask-nominatim-once-per-commune.md), which set
matching batches side by side aside for want of a lock per runner: `storeCityCoverage` already takes one. Amended by
[ADR 0084](0084-import-communes-ahead-and-measure-street-offsets-after-matching.md): batches of 16 runs.

## Context

After ADR 0082 a new runner with 200 runs across four neighbouring communes waited 21 to 24 s, measured the same
way (production wiring, real Nominatim and Overpass, empty database): about 10 s matching runs to streets, 6 s
of Overpass, 4 s of Nominatim. A runner whose communes were already imported waited 6.2 s over four hops, each
matching two batches of 32, one after the other.

Matching is processor time in PostGIS: for a batch of 32 runs, 190 ms building and cutting the corridors, 440 ms
measuring streets against them, 320 ms finding the nearest street to each trace point (ADR 0051). None of it can
be made cheaper without changing a stored share, and one connection uses one processor.

## Decision

- **Batches are matched in three lanes at once** (`matchInLanes`). Each takes its own runs (`FOR UPDATE SKIP
LOCKED`). A runner's city totals were already written under an advisory lock per runner: a batch waits for the
  one before it to commit, then reads its matches (each statement sees what is committed when it starts), so the
  last batch stores the whole. Three lanes leave two of the pool's five connections to everything else.
- **A cities hop matches up to twelve batches**, not two: a first history of 380 runs in one hop instead of six.
- **Discovery no longer matches a batch of its own**: its only caller, the cities hop, matches right after it.
- **A run with no street imported around either of its traces builds no corridor**: a new runner's first pass,
  before any of their cities has landed, found nothing at the full price.

## Results

Same scenario, twice after the change. The 48,596 run-to-street links and their shares are the same to the sixth
decimal (one hash over all of them, before and after).

| Measure                                 | ADR 0082   | After          |
| --------------------------------------- | ---------- | -------------- |
| Whole import, nothing imported yet      | 21 to 24 s | 15.8 to 18.4 s |
| First streets on the map                | 15 to 18 s | 11.6 to 12.6 s |
| Whole import, communes already imported | 6.2 s      | 2.1 s          |
| Hops for it, communes already imported  | 4          | 1              |

Against the 58 s before ADR 0081: 3.4 times faster with nothing imported, 27 times with the communes there.

## Options considered

- **Two cities imported at once in one drain**: measured, no gain. Overpass answers two requests at once in the
  time of two in a row (1.7 to 1.9 s each instead of 1.0), and the drain was 15.7 to 20.1 s with one lane, 15.9 to
  18.6 s with two.
- **One Overpass `is_in` request for every start point, in place of Nominatim**: 1.7 to 2.7 s for four points
  against 3.4 s, but another rule for which commune a point belongs to. Not for two seconds.
- **Measuring the distance to streets on fewer trace points, or a coarser corridor**: changes stored values.
- **More lanes**: needs a larger pool, and the production database has fewer processors than this machine.

## Consequences

- With nothing imported, what is left is waiting on others: 3.4 s between Nominatim lookups (their policy), 5 to
  6 s of Overpass answers, and a second round for the fourth commune (three queued imports per runner, ADR 0030).
  A hundred times faster than 58 s is 0.6 s: less than one Overpass answer. Only communes imported before the
  runner arrives remove that wait.
- With the communes there, the floor is PostGIS time per run, about 30 ms, divided by the processors the database
  has. Production has fewer than the twelve here: expect less than the three-fold gain measured locally.
- A hop holds three database connections while it matches.
- Three lanes that find nothing left each ask once: two more empty queries per round.

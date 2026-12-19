# 64. Aim loop searches at their target, and prepare a city's streets once per plan

Date: 2026-12-14

## Status

Accepted. Supersedes [ADR 0063](0063-aim-loop-searches-at-their-target.md). Amends [ADR
0025](0025-loop-planning-within-seconds.md) on the round-trip effort budget, on how a collection loop is fitted to the
budget, and on preparing a city twice per request. Amended by [ADR 0079](0079-spend-a-tenth-of-the-search-on-a-loop.md):
the effort budgets are 250,000 and 100,000 streets visited.

## Context

ADR 0063 made the loop searches of `/api/mobile/cities/plan` cheaper. It left one known waste, which it named as
the largest share of the planner's time still left: a city's streets were prepared twice per request.

- `planOuting` prepares the streets (`streetsAsRun`: drop copies, credit twins, cut at junctions) to choose where
  the outing starts. `buildRunPlanRoute` then prepares the already prepared streets again.
- The second pass is not a no-op, so it cannot simply be skipped. A street on a city's boundary and the
  neighbouring city's copy of it lie on the same points only once both are cut at junctions. The second pass then
  drops the copy. Skipping it changed real routes: in Ormesson-sur-Marne, an 8 km loop from outside the city went
  from 7.5 km of new street to 1.7 km.

This ADR restates the decisions of ADR 0063, which still hold, and adds the one on preparation, so the planner's
current shape is told in one place.

## Decision

We aim each search at where it is going, stop the collection loop at once when it cannot fit, and prepare a city's
streets once per plan, giving exactly what the two passes gave.

- **Aimed searches (from ADR 0063).** A search asked for one destination looks first at the streets leading
  towards it (A*, with the straight line left at the cost of a new street as a floor of what remains). It drops the
  streets from which the destination can no longer be reached within the length allowed.
- **Round-trip budget (from ADR 0063).** The round-trip effort budget is 1 million streets visited (it was 2.5
  million before ADR 0063).
- **Collection loop early exit (from ADR 0063).** Every tour keeps the stop that is given up last. That stop is
  walked alone first. When it is too long a run by itself, the collection loop gives no loop, without halving.
- **One preparation (new).** `streetsAsRun` returns, in one call, what the two passes returned:
  `withTwinsCredited(withoutCopies(cutAtJunctions(withTwinsCredited(withoutCopies(streets)))))`. The second cut
  at junctions is dropped, because cut streets cut again are unchanged.
- **Cached result (new).** The result is kept in a `WeakMap`, keyed both by the streets given and by the result
  itself. Preparing prepared streets returns them as they are.
- **Twins kept (new).** The twins found while crediting are kept with the result (`knownTwins`), so the search
  for twins is not run again on the same streets.

## Options considered

### Option A — Skip the second pass

Prepare once in `planOuting` and pass the result on unchanged. Smallest change, but it changes routes: the
neighbouring city's copies of boundary streets stay in the plan (Ormesson-sur-Marne above). Rejected.

### Option B — Make one pass idempotent by comparing streets after cutting

Change `withoutCopies` so it finds copies only on cut streets. Cleaner on paper, but it changes which streets
count as copies everywhere the preparation is used. Its effect on routes would need a new review of coverage
rules. Rejected for a performance change.

### Option C — Tell `buildRunPlanRoute` that streets are already prepared

Add a flag or a second entry point. It spreads the knowledge of preparation across callers and still needs the
exact two-pass result. Option D gives the same saving without a new parameter.

### Option D — One call with the two passes' result, cached (chosen)

Same routes, one cut instead of two, one twin search fewer, no change to callers.

## Consequences

### Positive

- On the 77 saved plan inputs, CPU time goes from about 48 s to 40 s, and street preparation with graph building
  from about 20 s to 15.5 s. No route changes.
- On 22 saved street sets (920,509 prepared streets), the prepared streets and their twins are the same, street
  by street, as with two passes.
- On 1,200 plans against the production database (240 runner/city pairs, five requests each), the routes match
  those of the production planner. The 9 plans that differ from the earlier snapshot are in four cities whose
  data changed since. Replayed with the production planner, they give the same routes as this change.
- With ADR 0063, the 90th percentile of a loop on those 1,200 plans is about 1.0 s, down from 1.7–2.2 s.

### Negative

- The aimed searches and smaller budget of ADR 0063 still changed 53 of the 1,200 routes. One strays further from
  the length asked: a 15 km loop that measures 12.0 km instead of 15.9 km.
- The collection loop early exit assumes a tour with more stops is never shorter than its last stop alone.
- Copies are still dropped and twins still credited twice: only the second cut and one twin search are saved.
  Removing those passes needs Option B and its review.
- The cache relies on prepared streets not being changed in place. A caller that changes them would get stale
  results on the next call with the same array.

### Neutral

- On the demo account's small city, `/api/mobile/cities/plan` stays at 2.6–3.1 s in production. Preparation is a
  small share of the time in small cities.
- One-way plans are the same route byte for byte as before ADR 0063.

## References

- `src/lib/coverage/run-plan-route.ts`: `streetsAsRun`, `withTwinsCredited`, `twinSegments`, `streetSearch`
  (`Walking.toward`), `roundTrips`, `collectionLoop`, `ROUND_TRIP_EFFORT`
- [ADR 0025](0025-loop-planning-within-seconds.md)
- [ADR 0063](0063-aim-loop-searches-at-their-target.md)

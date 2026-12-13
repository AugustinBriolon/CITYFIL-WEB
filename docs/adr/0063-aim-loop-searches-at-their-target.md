# 63. Aim loop searches at their target, and stop a collection loop that cannot fit

Date: 2026-12-13

## Status

Accepted. Amends [ADR 0025](0025-loop-planning-within-seconds.md) on the round-trip effort budget and on how a
collection loop is fitted to the budget.

## Context

`/api/mobile/cities/plan` was the slowest route of the app: 3 to 4 s in production for an 8 km loop in a small
city, up to 17 s against the production database for the largest ones. Measured on 77 saved plan inputs (11
runner/city pairs, loops of 5 to 25 km), the planner's CPU time split into round trips 36%, collection loop 32%,
street preparation 27%.

- Round trips spent their whole budget of 2.5 million streets visited after drawing 25 to 180 of their 288
  circles: each leg between two waypoints searched all around itself until it met the waypoint.
- The collection loop returned no loop in any of the 66 loop cases, yet cost up to 4.9 s: in a city with more
  left to run than scraps, it walked a dozen tours by halving before finding that none fits.

## Decision

We aim each search at where it is going, and stop the collection loop at once when it cannot fit.

- A search asked for one destination looks first at the streets leading towards it (A*, with the straight line
  left at the cost of a new street as a floor of what remains), and drops those from which the destination can
  no longer be reached within the length allowed. The walk found costs the same as before.
- The round-trip effort budget goes from 2.5 million to 1 million streets visited. Aimed, a leg visits 4 to 5
  times fewer streets, so 1 million still draws more circles than 2.5 million did.
- Every tour of a collection loop keeps the stop that is given up last. That stop is walked alone first: when it
  is too long a run by itself, the collection loop gives no loop, without halving.

## Options considered

### Option A — Lower the effort budget only

One line, but every visit saved is a circle not drawn: at 600,000 visits unaimed, large cities would draw about
a quarter of the circles they did.

### Option B — Skip the collection loop above a ratio of unfinished street to budget

Cheap, but a threshold to tune, and a city of scattered scraps well above it would lose its collection loop.

### Option C — Aim the searches, smaller budget, early exit (chosen)

Fewer visits for the same walks, and the early exit only skips work whose answer is already known.

### Option D — More CPU for the Vercel function

No code change, but a higher bill for every route of the project, and the planner stays as wasteful.

## Consequences

### Positive

- On the 77 saved inputs, CPU time goes from 79 s to 47 s, the slowest plan from 5.7 s to 3.4 s. The collection
  loop goes from 25 s to 4.8 s without changing one route.
- On 1,200 plans against the production database (240 runner/city pairs, five requests each), the 90th
  percentile of a loop goes from 1.7–2.2 s to about 1.0 s, the slowest from 17.5 s to 4.5 s.
- On the 77 inputs, 17 routes change: 11 conquer more new street, 6 less, 0.6% more in total; the distance from
  the length asked falls by 6%.

### Negative

- 53 of the 1,200 plans are no longer the route drawn before. One strays further from the length asked than it
  did: a 15 km loop that now measures 12.0 km instead of 15.9 km.
- The early exit assumes a tour with more stops is never shorter than the tour of its last stop alone. Where
  that would not hold, a collection loop that halving might have found is not looked for.

### Neutral

- One-way plans are unchanged: all 240 are the same route byte for byte.
- Cities are still prepared twice per request (ADR 0025): now the largest share of what is left.

## References

- `src/lib/coverage/run-plan-route.ts`: `streetSearch` (`Walking.toward`), `roundTrips`, `collectionLoop`,
  `ROUND_TRIP_EFFORT`
- [ADR 0025](0025-loop-planning-within-seconds.md)

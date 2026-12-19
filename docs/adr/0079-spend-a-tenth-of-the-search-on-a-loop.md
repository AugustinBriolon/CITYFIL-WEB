# 79. Spend a tenth of the search on a loop

Date: 2026-12-19

## Status

Accepted. Amended by [ADR 0080](0080-measure-loop-searches-on-paris-and-try-smaller-asks.md): the round-trip budget
is back to 1 million visits; the tenth held for the tour search only. Amends the effort budgets of [ADR 0025](0025-loop-planning-within-seconds.md) and
[ADR 0064](0064-aim-loop-searches-and-prepare-streets-once.md).

## Context

A loop plan and the finish estimate search until they have visited a set number of streets (`COLLECTION_EFFORT`,
`ROUND_TRIP_EFFORT`), so the same request always gets the same route. At 2.5 million and 1 million visits that budget,
not the size of the city, set the wait: a loop took about 1 s on a small town and up to 2.5 s on real cities, and the
finish estimate up to 1.4 s. A one-way plan takes a few milliseconds.

## Decision

Both budgets are divided by ten: 250,000 and 100,000 visits.

Measured on the streets of Colombes, La Garenne-Colombes and Levallois-Perret as the app loads them, in five states
(newcomer, the local runner, and 50, 85 and 95 % finished, grown outward from a few points), three starts, five
lengths from 2 to 20 km, loop and one-way, two salts: 900 plans and 90 estimates per budget.

| Visits allowed | New streets | Cities finished | Plan mean / slowest | Estimate mean / slowest |
| -------------- | ----------- | --------------- | ------------------- | ----------------------- |
| as before      | 4,310 km    | 140             | 232 / 2,510 ms      | 290 / 1,401 ms          |
| ÷ 3            | −0.1 %      | 140             | 145 / 999 ms        | 145 / 597 ms            |
| ÷ 10 (chosen)  | −1.0 %      | 140             | 80 / 462 ms         | 72 / 296 ms             |
| ÷ 30           | −1.6 %      | 140             | 50 / 330 ms         | 47 / 223 ms             |

## Options considered

- **÷ 3**: no measurable loss, still a second for the slowest plan.
- **÷ 10 (chosen)**: the slowest plan five times faster for 1 % fewer new streets and no city left unfinished.
- **÷ 30**: little more speed for a further 0.6 % loss.

## Consequences

- Plans and estimates answer in under half a second on these cities; the property suite (ADR 0078) and every planner
  test pass unchanged.
- Routes change: the same request gets a different, sometimes slightly shorter-on-new-streets loop than before. Saved
  routes are stored whole and are not affected.
- Three cities of one region are the evidence. If larger cities show a loss, move the budget, measured the same way.

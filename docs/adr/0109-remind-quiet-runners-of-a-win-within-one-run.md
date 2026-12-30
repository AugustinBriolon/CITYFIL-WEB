# 109. Remind quiet runners of a win within one run

Date: 2026-12-30

## Status

Accepted. Replaces the goal named by [ADR 0076](0076-remind-quiet-runners-from-day-four-every-three-days.md), not when
reminders go out.

## Context

A reminder named the city with the fewest metres left, however many that was. On 30 December 2026 it would have said
"only 10 to 14 km left" to six of ten accounts, in cities 3 to 27 % done. A city finished at 99.93 %, complete for the
rest of the app, still had "20 m left". No runner had a city that one run could finish, but nine of the ten accounts
had a neighbourhood less than 5 km from conquered in a city they had run in lately.

## Decision

A reminder names, in this order:

1. **the neighbourhood closest to conquered, 5 km of streets away at most**, in a city run in during the 60 days before
   the runner's latest run: one seen on holiday is no goal;
2. the city closest to finished, under the same 5 km and not already complete;
3. nothing: "your streets are waiting".

## Options considered

- **Only add the 5 km limit to cities.** Two lines, but every reminder of today would become the generic one.
- **Weigh distance from home.** Better aimed, but it needs a home position, which Cityfil does not keep on purpose.

## Consequences

- What a reminder promises can be done in one planned run.
- App 2.4.0 does not show neighbourhoods: there, a tap opens the city, where the goal's name does not appear until 2.5.0.
- 5 km and 60 days are judgements; no record of opened notifications can correct them yet.

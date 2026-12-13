# 58. Enforce the measured usage caps

Date: 2026-12-13

## Status

Accepted

Amends [ADR 0049](0049-cap-costly-actions-per-runner-in-the-database.md)

## Context

[ADR 0049](0049-cap-costly-actions-per-runner-in-the-database.md) counted three actions without refusing them:
position lookups (60 an hour), route plans (60 an hour) and street reads (120 an hour). They were to be switched on
once real traffic showed nobody near them. Until then one account could still loop on them, and each lookup may
reach Nominatim, whose public service allows about one request a second for the whole app.

Traffic since 2026-12-10, from `usage_events` (kept two days) and the production logs:

- No "Usage cap passed" line in the logs.
- At most 2 position lookups, 4 street reads and no route plan by one runner in one hour.

The data is thin: the app has a handful of runners. The iOS code was read to find the busiest honest pattern for
each action:

- **Street reads**: one per city opened on the map.
- **Route plans**: one per tap on a plan or "another loop".
- **Position lookups**: asked automatically each time the phone moves to a new ~500 m grid cell, so the busiest
  honest case is a passenger on a motorway with the app open, about 240 an hour. At 60 an hour they would hit the
  cap within 15 minutes and still be refused, with the wrong city shown, for up to an hour after arriving.

## Decision

We will refuse all three actions past their cap, with the same 429 and `Retry-After` as the other caps. Route plans
stay at 60 an hour and street reads at 120. Position lookups go up to 300 an hour, above the motorway case.

The `enforced` flag and the report-only branch are removed: every cap now refuses, and a future cap to measure first
can bring the flag back.

## Options considered

### Option A — Enforce all three, position lookups raised to 300 an hour (chosen)

Every costly action now has a working cap. An honest runner, even one travelling fast, stays below each cap. One
account can still make 300 lookups an hour: that stays far under Nominatim's one request a second, and most lookups
are answered from the database before Nominatim is reached.

### Option B — Enforce all three at the ADR 0049 numbers

This is a tighter cap on a looping account. But a passenger with the app open hits the lookup cap within a quarter of
an hour, which breaks the rule that an honest runner must not notice.

### Option C — Keep measuring

There is no risk to honest runners, but three costly routes stay uncapped against a hostile account, for a traffic
sample that will stay small while the app is in beta.

## Consequences

### Positive

- A single account can no longer loop on position lookups, route plans or street reads.
- One mode per cap: the limiter code and its tests are simpler.

### Negative

- The numbers rest on code reading and two days of light traffic, not on a busy period. A refused honest runner shows
  up as a "Usage cap passed" warning in the logs, which is where to look before raising a cap.
- When a lookup is refused, the iOS home screen keeps the last city it showed. It asks again only after the next
  ~500 m move.

### Neutral

- The caps stay per account and per sliding hour; nothing changes for signed-out callers.

## References

- [ADR 0049](0049-cap-costly-actions-per-runner-in-the-database.md)
- `src/server/usage/usage-limiter.ts`
- iOS: `MapHomeView.refreshHere` (lookups), `MapModel.loadCity` (street reads), `MapModel.requestPlan` (plans)

# 101. Start every board again each month

Date: 2026-12-25

## Status

Accepted. Amends [ADR 0044](0044-global-ranking-on-unique-street-km-runner-profiles-and-badges.md),
[ADR 0046](0046-freeze-finished-months-of-the-season-board.md) and
[ADR 0092](0092-split-cities-into-neighbourhoods.md).

## Context

"This month" meant three things:

- The runners board counted only streets **never run before**. The more a runner had explored, the less they could score,
  and the page did not say so: its kilometres read as kilometres run.
- A city's Keeper counted a street again at **every run**, and only among runners who had finished the city. Nobody has.
- A neighbourhood's Keeper counted distinct streets, for anyone with at least 1 km.

Runners at 0 m filled the boards as well.

## Decision

- **One rule everywhere.** On the 1st of each UTC month every board starts again at 0. A street counts once in the month,
  whether or not it was run before: a 5 km loop run twenty times is 5 km. `streetsRunDuring` is the shared definition
  for cities, champions and frozen months, twin carriageways included ([ADR 0023](0023-twin-carriageways-credited-in-coverage.md)).
- **All time stays unique streets since the first run.** That is where exploring keeps its value. The month's board also
  says how many of the viewer's kilometres were never run before (`yourNewMeters`).
- **Season badges keep counting streets never run before** (`season_new_meters`): a usual loop earns a place, not a badge.
- **First of the month** (Keeper) is open to anyone with 1 km (`KEEPER_MIN_METERS`), city or neighbourhood, finished or
  not. **First ever** (Founder) does not change.
- **Champions are kept.** Freezing a month also records who came first in each city and neighbourhood
  (`city_season_champions`, `zone_season_champions`), before the month's results, which mark it as done.
- **Nobody is ranked at 0 m.** The viewer's own line is still sent, one place past the last and out of `total`: released
  apps read a missing line as "hidden from rankings".
- **A neighbourhood carries its boards**: five lines and the viewer's own, for the month and all time, so that opening one
  asks the server nothing.
- November 2026, frozen under the old rule, is frozen again under this one.

## Options considered

- **Only streets never run before (as it was).** Rewards exploring, but punishes whoever explored most.
- **Every kilometre run.** Simple, but a lap of a track would win a city.
- **Distinct streets of the month (chosen).** Equal chances every month. Its cost: the same streets every month are enough
  to score, hence the all-time board and the badges above.

## Consequences

- Neighbourhoods still count only runs Cityfil holds itself (ADR 0092) while cities count Strava's too: a runner can lead
  a city and be absent from its neighbourhoods. The app says so.
- Boards are empty on the 1st. The app shows the finished month until someone runs.
- Cutting a city again (deleting its `city_zones`) drops its neighbourhoods' champions.
- `streetsRunDuring` reads every runner's runs of the month; past thousands of runs a month it needs a filter by city.

# 92. Split cities into neighbourhoods

Date: 2026-12-22

## Status

Accepted; the cut, the names and the date of a conquest are replaced by [ADR 0094](0094-neighbourhoods-from-official-districts.md). Extends [ADR 0009](0009-city-rivalries-public-profiles-and-titles-after-100.md) and
[ADR 0044](0044-global-ranking-on-unique-street-km-runner-profiles-and-badges.md).

## Context

Nobody has finished a city. The median city stored has 81 km of streets and Paris 1,531 km, while a runner adds a
median of 6.9 km of new streets in a month (ADR 0044): the smallest win the app celebrates is a year away for most.
A win must be within reach of a slow runner, and still worth taking for a fast one.

## Decision

- **A neighbourhood is about 10 km of streets**: one or two months for a median runner. A city under 15 km is one
  neighbourhood, itself. The city's own percentage does not change.
- **Made by Cityfil, from the streets.** `ensureZones` groups the middles of a city's street pieces around
  `round(length / 10 km)` centres (`ST_ClusterKMeans`). A street piece belongs to the nearest centre, and the outline
  drawn is that centre's Voronoi cell cut by the commune's boundary. Measured: Paris 153 neighbourhoods in 5 s, once,
  Colombes 11 of 8 to 11 km each; the woods of Paris make a few small ones.
- **Named after its longest street**, one no other neighbourhood took.
- **Permanent.** Centres are stored (`city_zones`) and streets imported again join them, so a conquest never changes
  shape. A city is split when a runner opens it or runs in it, never ahead.
- **Conquered at 95 %** of its street length, fully covered: a closed gate must not hold ten kilometres of streets.
  Finishing the city still takes every street. A conquest (`zone_conquests`) is kept for good.
- **Titles.** Founder: the first to conquer it, for good. Keeper: who ran the most distinct streets there this month,
  1 km at least, whether they finished it or not, so a newcomer can take it. Both rest only on runs Cityfil holds
  itself (`source = 'cityfil'`: recorded in the app or read from Apple Health), and names follow the usual visibility.
- **Territory**: the runner's largest block of conquered neighbourhoods that touch, across city limits.
- **Weekly streak**: weeks in a row (UTC, from Monday) with at least 50 m of streets never run before. Weekly, not
  daily: a game must not push anyone to run without rest.

## Options considered

### Option A — Groups of streets made by Cityfil (chosen)

- Pros: the same rule in every city of every country, sizes chosen for the game, no data to import or keep up to date.
- Cons: not the neighbourhoods locals name; a boundary may cut a street in two.

### Option B — INSEE's IRIS districts

- Pros: official, with names.
- Cons: France only and only larger communes; about 2,000 residents each, so too small and uneven in street length;
  they would have to be merged and renamed anyway.

### Option C — Arrondissements

- Pros: everyone knows them.
- Cons: three cities have them, and one of Paris holds 77 km of streets on average: still a year.

### Option D — Squares on a grid

- Pros: simple.
- Cons: another product's game, and it says nothing of streets.

## Consequences

- The first person to open a very large city waits a few seconds for its split.
- City boards and the runners board still count runs imported from Strava; moving them to own runs waits until runners
  have a way to bring those runs, or the boards would empty overnight.
- Real neighbourhood names can replace the street names later without touching a conquest.

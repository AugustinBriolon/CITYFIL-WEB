# 82. Match a new runner's runs once, and ask Nominatim once per commune

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0024](0024-tiled-street-import.md) on when runs are matched during an import,
[ADR 0013](0013-partial-street-coverage-credit.md) on how a street's covered share is measured, and
[ADR 0081](0081-ask-overpass-only-for-the-city-and-pair-twins-without-a-nested-loop.md), which sped up the street
import alone. Amended by [ADR 0083](0083-match-a-runners-batches-side-by-side.md): batches are matched
side by side after all.

## Context

ADR 0081 timed one city's import. Timed end to end instead, on the production wiring with the real Nominatim and
Overpass and an empty database, a new runner with 200 runs across four neighbouring communes waited 58 s:

| Step                      | Time   | Why                                                                   |
| ------------------------- | ------ | --------------------------------------------------------------------- |
| Matching runs to streets  | 42.7 s | 29 batches of 32: each run matched 4.1 times, 42 ms each              |
| Discovering the communes  | 10.7 s | 9 lookups a second apart (Nominatim's usage policy), 0.2 s of network |
| Overpass                  | 3.8 s  | already reduced by ADR 0081                                           |
| Storing streets, the rest | 1 s    |                                                                       |

Matching was slow three ways. Every cell that landed sent back to matching every run of the 0.1° square around it,
not the runs through the city. Every city that landed did so again, and neighbouring towns share most of their
runs. And a run's corridor was built from its trace twice over (the full trace and the summary are the same line
until Strava's details are read), then every street near it was cut against the whole corridor, twice.

## Decision

- **A street is measured against small pieces of the corridor** (`ST_Subdivide`, 64 corners) and the lengths
  summed, and the summary trace joins the corridor only when a full trace stands beside it.
- **A cell sends back to matching only the runs through the city's part of it.**
- **A drain matches once, after its last city**, as many batches as its cities would have had. A small city's cells
  land together and are matched together; a city larger than a cell still matches cell by cell, so a runner sees
  streets while a long import goes on. `processNext`, one city on its own, still matches right away.
- **Nominatim is asked for the commune's outline with its answer** (`polygon_geojson`). The outline goes into
  `city_catalog`, and the points still waiting that lie inside it need no lookup: one per commune instead of one per
  grid cell. The next runner there finds the commune in the catalog and asks nothing.

## Results

Same scenario, twice after the change.

| Measure                  | Before | After         |
| ------------------------ | ------ | ------------- |
| Whole import             | 58 s   | 21 to 24 s    |
| First streets on the map | 39 s   | 15 to 18 s    |
| Matching                 | 42.7 s | 9.8 to 12.1 s |
| Discovery                | 10.7 s | 3.9 to 4.7 s  |
| Nominatim lookups        | 9      | 4             |

The 48,596 run-to-street links are the same ones. Recomputed with the former statement on the final database, the
covered share differs by 5.7 × 10⁻⁷ at most (the pieces' lengths summed, against one length), and no street
changes side of the 85 % that makes it covered.

## Options considered

- **Matching batches side by side**: each one rewrites its runner's city totals from what it can see; two at once
  can store a stale total. Not without a lock per runner.
- **Matching a run only against the city that just landed**: the corridor and the distance to the nearest street
  are computed per run again either way, and the links of the other cities must be kept apart from a full rematch.
- **A cheaper measure than the corridor** (points sampled along a street): changes every runner's percentages.

## Consequences

- 2.5 times faster end to end, not a hundred. What is left has a floor each: a second between two Nominatim
  lookups (their policy), about a second per Overpass request, and about 20 ms per run in PostGIS (its corridor,
  and the nearest street to each of its points, ADR 0051).
- A new runner whose communes are already in the catalog and already imported pays only for matching.
- Covered shares may differ from a former match in the seventh decimal.
- `city_catalog` now also holds communes found through Nominatim, with Nominatim's outline: used to find a runner's
  communes only, never as a city's boundary.

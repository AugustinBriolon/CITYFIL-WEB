# 81. Ask Overpass only for the city, and pair twins without a nested loop

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0024](0024-tiled-street-import.md) on what a cell asks of Overpass and [ADR
0033](0033-two-concurrent-city-imports.md) on how many requests one import holds. Amended by [ADR
0082](0082-match-a-new-runners-runs-once-and-ask-nominatim-once-per-commune.md). Amended by [ADR 0085](0085-ask-overpass-a-dozen-times-per-city-and-pair-twins-through-a-grid.md): twins are paired through a grid.

## Context

A new runner waits for each city they ran in that Cityfil has not imported yet. Timed on the production path (queue,
cells, matching) against the public Overpass instance from a development machine, into an empty database:

- A cell asked for every street of a fixed 0.1° box, about 80 km², then kept what lay inside the city. Bois-Colombes
  (under 2 km²) downloaded 9.2 MB to keep 43 km of streets; a commune across a grid line did so two to four times.
- Pairing twin carriageways at the end took 28 s of Lyon's 39 s. The streets had just been written, so the planner
  had no figures on them and compared every named piece with every other one by one; the same statement takes 0.7 s
  once it may not.
- Cells were fetched and stored one after the other, the database idle during each fetch.

## Decision

- **A cell asks only for the part of it inside the city's bounding box** (`importExtent`, `boxWithin`). What is
  stored is unchanged: streets were already clipped to the boundary within the cell.
- **A city no larger than one cell is asked for once**, and that answer serves all its cells (`fitsOneCell`). A hop
  cut short asks again for the cells still to come.
- **The cell after the current one is asked for while the current one is fetched and stored.** One import holds two
  Overpass requests at most; with two imports at once (ADR 0033) that can exceed the two slots an instance grants,
  and the client then falls back to the next instance as it already does on a refusal.
- **Twins are paired with nested loops switched off for that statement** (`pairTwins`, `SET LOCAL`), in the tiled
  import, the whole-city import and `rebuildTwins`.

## Results

Wall time of one city's import, twice each after the change. Segments, their geometry (an MD5 over every stored
piece), and twin pairings are identical before and after on every city.

| City          | Streets  | Before  | After          | Download         | Requests |
| ------------- | -------- | ------- | -------------- | ---------------- | -------- |
| Bois-Colombes | 43 km    | 6.1 s   | 1.6 to 1.7 s   | 9.2 MB to 0.8 MB | 2 to 2   |
| Asnières      | 107 km   | 7.4 s   | 2.5 to 2.7 s   | 18.3 to 2.1 MB   | 3 to 2   |
| Nanterre      | 243 km   | 17.4 s  | 2.7 to 2.8 s   | 38.3 to 4.0 MB   | 5 to 2   |
| Versailles    | 331 km   | 13.8 s  | 3.0 to 4.0 s   | 22.8 to 3.7 MB   | 5 to 2   |
| Lyon          | 947 km   | 44.0 s  | 5.9 to 7.9 s   | 22.6 to 15.7 MB  | 4 to 4   |
| Marseille     | 2,614 km | 167.9 s | 20.3 to 22.2 s | 28.9 to 23.5 MB  | 13 to 13 |

## Options considered

- **Skip the intersection for streets wholly inside the city**: halves Marseille's inserts (12.2 to 6.7 s) but stores
  different pieces (Bois-Colombes: 1,227 segments for 1,349). Rejected: imports must not change what a city is.
- **`ANALYZE` before pairing**: fixes the plan as well, but scans a table every city shares.
- **More cells asked for at once**: faster for Marseille, past what a public instance grants one client.

## Consequences

- Four to eight times faster here, not a hundred: one Overpass request takes about a second whatever it asks, and a
  city needs two (its boundary, then its streets). Only a city already imported costs a new runner nothing.
- In production, where a request waited about 30 s for a slot (ADR 0024), a commune goes from three to five requests
  to two. Not measured there.
- `fetch_ms` of a cell is now the time its own request took, also when it was asked for ahead.

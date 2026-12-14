# 68. Keep city streets in files outside the database

Date: 2026-12-15

## Status

Accepted. Builds on [ADR 0065](0065-send-plan-streets-as-encoded-polylines-and-keep-query-statistics.md).

## Context

Cities are imported ahead of their runners ([ADR 0041](0041-import-every-commune-above-a-population.md)) so that a
newcomer's city is ready when they arrive, and the product should be able to hold every city in the world.

Measured in production on 2026-12-14:

- `street_segments` holds 4,335,283 segments (167,569 km of streets, 762 cities) in 742 MB of table and 311 MB of
  indexes: 242 bytes per segment. It is 90% of the 1.17 GB database.
- 26% of the segments are in a city with a runner (176 cities). The rest is read only to plan loops on public pages.
- The streets a plan starts from are the same for every runner and only change when a city is imported again. Yet
  every plan read them from the database, geometry included, and that read was most of the database's network
  transfer (ADR 0065).
- The same streets as a gzipped file weigh 37 bytes per segment (Colombes with its neighbours' border streets:
  5,130 segments, 188 kB), 6.5 times less than in Postgres.

The world's runnable network is not measured yet. Any plausible size (tens of millions of kilometres, so hundreds of
gigabytes at today's 6.3 kB per kilometre) puts the spatial index far beyond the memory of the 1 CU compute, and
makes storage, compute and transfer grow with the number of cities instead of the number of runners.

## Decision

We treat streets as reference data, apart from runners' state.

1. **A file per city.** `CityStreetFiles` keeps, per city, its streets and its neighbours' along its boundary as
   encoded polylines with the attributes a plan needs, gzipped. The file carries a version derived from the import
   time and street length of the city and of the neighbours it borders; a file with another version is rewritten
   from the database on the next read. There is no import hook to forget: the nightly warm-up fills the files.
2. **Plans read the file.** `loadPlanSegments` takes the city's streets from the file and asks the database only for
   what differs from one runner to the next: the ids of the segments they ran, the reported ways, and the few
   streets around a start outside the city. Without a file store, the same code reads the streets from the database.
3. **A reference for coverage.** `pnpm coverage:reference <file>` writes a fingerprint of every run's covered
   streets keyed by the street itself (OSM way and geometry), not by row id, then compares against it. It is the
   proof required before streets of cities without a runner leave Postgres.

Not decided here, and each needs its own ADR: removing cold cities' segments from Postgres and loading them back
when a first runner arrives; building files from OSM extracts instead of Overpass; segment ids that survive a
re-import.

## Options considered

### Option A — Keep everything in Postgres and optimise the table

Simplify geometries to 1 m (measured: 84 to 63 bytes per geometry), rebuild the GiST index, narrow the columns.
About 25% smaller in all. Pros: no new component. Cons: the cost still grows with the number of cities, and the
index still has to fit in memory.

### Option B — Drop the cities nobody runs

Removes 74% of the table at once. Rejected by the product owner: a newcomer's city must be ready.

### Option C — Files for reference data, Postgres for runners' state (chosen)

Pros: reading a city costs the database a version check; files cost 6.5 times less to store and are served without
compute; it is the first step towards cities that live only as files. Cons: a second place where streets live, kept
honest by the version; one more service to configure.

### Option D — Vector tiles (PMTiles) for everything

The right shape for drawing a map, not for planning: the planner needs whole streets with ids and attributes, not
clipped tile features. Kept for the map layers later.

## Consequences

### Positive

- A plan no longer transfers a city's geometry from the database: only ids and a version.
- The file format and the coverage reference are what the next steps (cold cities out of Postgres) build on.

### Negative

- A file store has to be configured in production; until then plans read the database as before, with two more
  columns per street.
- A neighbour imported one grid cell at a time (ADR 0024) changes its border streets without changing the version
  until its last cell; the file lags until then.
- Street reports and runs are applied in the application instead of in SQL.

### Neutral

- The file keeps coordinates at six decimals, as plans already did (ADR 0065): enough to plan, not to rebuild the
  table from.

## References

- [ADR 0041](0041-import-every-commune-above-a-population.md), [ADR 0065](0065-send-plan-streets-as-encoded-polylines-and-keep-query-statistics.md)
- `src/server/streets/city-street-files.ts`, `scripts/coverage-reference.ts`

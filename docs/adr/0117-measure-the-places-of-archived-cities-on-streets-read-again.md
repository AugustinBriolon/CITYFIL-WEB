# 117. Measure the places of archived cities on streets read again from the bucket

Date: 2027-01-01

## Status

Accepted by the owner. Amends [ADR 0062](0062-name-parks-and-watersides-on-city-pages-from-openstreetmap.md) and
[ADR 0089](0089-archive-the-streets-of-cities-nobody-runs-in.md).

## Context

A city page names a park by the kilometres of paths inside it, measured on the city's own street segments. Archiving
took those segments away. On 1 January 2027, of 2,232 cities, 581 had their places read after they were archived, so
every park was 0 m long or none was kept, and 462 archived cities were never read. Their pages name no place at all:
Saint-Omer holds an 18 ha public garden with "0 m" of paths. Places were also frozen with the page, so measuring them
again would have changed nothing on screen.

## Decision

- **Measure on streets read again from the street cells** (ADR 0087), cut as an import cuts them, in a temporary table
  dropped with the transaction. Only the figures are kept: the database does not grow.
- **By hand, one job per city**: `GET /api/internal/cron/measure-archived-places?limit=N&write=1` queues the largest
  never read; `?city=<id>` measures one. Nothing is written without `write=1`. A city measured on no street fails
  instead of storing zeros.
- **Places are read apart from the city's figures** (`loadCityPlaces`), as its neighbours are (ADR 0116): kept 30 days,
  never frozen, forgotten as soon as they are measured again.
- **A city is not archivable until its places were read.**
- **The city sitemap dates a page by its streets or its places**, whichever changed last. `updated_at` and the loops'
  dates do not move.

## Options considered

- **Import the streets again, measure, archive again**: writes and deletes about 1.7 GB of segments and plans three
  loops per city again.
- **Name parks by their area when no path is measured**: one template change, but the page would mix two measures and
  name parks nobody can run in.

## Consequences

- One Overpass question per city, about 1,050 in all, one after the other.
- The 581 cities read too late must have `places_imported_at` cleared, by hand and after a backup, to be listed.
- Cells are as fresh as their extract, so a path mapped since is missed until the next build.

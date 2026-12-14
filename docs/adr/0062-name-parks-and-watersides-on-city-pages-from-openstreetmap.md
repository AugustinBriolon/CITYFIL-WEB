# 62. Name parks and watersides on city pages from OpenStreetMap

Date: 2026-12-13

## Status

Accepted

## Context

A city page is titled "Courir à {ville}" and its FAQ asks "Où courir à {ville} ?". Until now it answered "wherever
there are streets you have not run", which names no place. The pages that hold this search today (Komoot for
Colombes, checked on 13 December 2026) name parks and riversides with distances
(`docs/marketing/seo-geo-aeo-audit-2026-12-13.md`). The database held streets only: 684 city pages, no park, no
river.

Two constraints shape the answer. The production database is already 1,120 MB, mostly street geometry. And the
public Overpass instances are shared: the import must stay one modest request per city.

## Decision

We will read each city's named, public parks, gardens, nature reserves, woods, rivers and canals from OpenStreetMap
in one Overpass request, and keep them as figures in a new table `city_places (area_id, kind, name,
area_square_meters, path_meters)`:

- A park or wood is built from its rings in PostGIS and measured against the city's own `street_segments`: every
  segment except steps whose midpoint lies inside it. That is the "km d'allées" the page shows.
- A river or canal is kept as its line; the paths counted are the car-free segments (`pedestrian`, `footway`,
  `path`) within 120 m of it. The distance is wide because a large river's centre line is far from its bank.
- Shapes sharing a kind and a name are one place. No geometry is stored.
- `areas.places_imported_at` marks a city as read, so a city with no park is not asked again.
- The page names at most six parks with 300 m of paths or more and three watersides with 500 m or more; the FAQ
  answer is written from the first three parks and the watersides. A city without places keeps the old answer.
- `pnpm osm:import-places [max]` reads every city page still unread, the largest first, two seconds apart.

## Options considered

### Option A — Derive the answer from existing street segments

Name the longest named footpaths and pedestrian streets already in `street_segments`. No migration and no request.
It finds "Chemin de Halage" and "Coulée Verte" in Colombes, but no park: paths inside a park rarely carry the
park's name, and a town like Lavelanet has 24 km of paths with no name at all.

### Option B — Import places as figures (chosen)

One Overpass request per city, measured once, a few rows per city. Finds Parc Pierre-Lagravère (9.1 km of paths,
29 ha) and 3.6 km of car-free paths along the Seine in Colombes. Costs a migration, a backfill of 684 requests and
this ADR.

### Option C — Store the park and river geometry

Would allow a map of the parks and exact queries later. Adds geometry to a database near its plan's limit for a
block that shows names and two numbers.

## Consequences

### Positive

- The 684 city pages answer their main search with places and distances no other source computes this way.
- The table is small (tens of rows per city) and derived: it can be dropped and rebuilt at any time.

### Negative

- New cities get their places from the pipeline watchdog (every 30 minutes, three cities a tick, after the street
  queue), which also retries the cities Overpass refused; `pnpm osm:import-places` stays for a full pass by hand.
- "Within 120 m" is an approximation: beside a narrow canal it can count a path one street back.
- A park that straddles two cities shows its whole surface, but only the paths inside the city.
- Places are only as good as OpenStreetMap's names and `access` tags in that city.

### Neutral

- Reading places does not change `areas.updated_at`, the date city pages and the sitemap show.

## References

- `docs/marketing/seo-geo-brief.md` §6.2, item 8
- `docs/marketing/seo-geo-aeo-audit-2026-12-13.md`, action 10
- ADR 0037 (public city pages), ADR 0008 (street coverage)

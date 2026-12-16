# 74. List saved routes with an outline made by the database

Date: 2026-12-16

## Status

Accepted. Completes [ADR 0034](0034-saved-routes-planned-on-the-web-run-on-the-phone.md), which left the streets out of
lists.

## Context

The phone and the web now have a page for saved routes, all of them or one city's. Names do not tell routes apart: the
default one is the city and the length ("Montreuil · 7.9 km"), and few runners type another. What a runner recognises is
the shape, on a map and beside the name. Lists had no geometry, and a stored plan is heavy: up to 20,000 points, with
its turns, for up to 50 routes a runner.

## Decision

`GET` and `POST /api/mobile/routes` answer each route with an `outline`: one GeoJSON MultiLineString, the stored streets
simplified to 0.00003 degrees (about 3 m) and rounded to 5 decimals. PostGIS computes it in the list query from the
stored plan. Both clients draw the thumbnails and the map from the outline alone; the phone still reads the whole plan
to run a route.

The field is an addition: apps already installed ignore it.

## Options considered

### Option A — Outline computed in the list query

No migration, no second copy to keep in step, and full plans never leave the database. Costs a simplification per route
on each read, for 50 routes at most.

### Option B — Outline stored in a column when a route is saved

Cheaper reads. Needs a migration and a backfill, and a new tolerance would mean rewriting every row.

### Option C — Full plans in the list

No new field. Megabytes for a list in the worst case, over a link whose traffic is billed (ADR 0065).

## Consequences

### Positive

- On four routes planned in Colombes (4 to 11 km), the outline is 2.8 to 3.3 m from the stored streets at most, with a
  fifth of the points; six routes weigh 12 kB before compression. An integration test holds the gap under 5 m, measured
  by PostGIS.
- The web shows and opens saved routes without another request.

### Negative

- The outline is not exact: it must not guide a run.

### Neutral

- `tests/fixtures/saved-route.json`, shared with the iOS tests, carries the outline too.

## References

- `src/server/repositories/saved-route-repository.ts`, `src/lib/routes/route-outline.ts`
- https://postgis.net/docs/ST_Simplify.html

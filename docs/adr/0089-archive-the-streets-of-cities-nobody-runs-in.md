# 89. Archive the streets of cities nobody runs in

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0041](0041-import-every-commune-above-a-population.md) and
[ADR 0084](0084-import-communes-ahead-and-measure-street-offsets-after-matching.md): communes imported ahead for their
pages no longer keep their streets in the database.

## Context

The production database holds 2.25 GB, 2,107 MB of it street segments, for ten users. 2,213 cities are stored; 192
have a matched run or a runner who linked them, and 1,812 have neither nor touch one that has. They were imported
ahead so that their public pages exist and a runner's arrival is instant. Since ADR 0087 a city's streets come back
from the bucket's street cells in seconds, and since ADR 0088 its pages' data is kept in the bucket. Storage is billed
at $0.35 per GB-month, and Neon's free plan stops at 0.5 GB per project.

## Decision

- `areas.streets_archived_at` (migration 0034) marks a city whose street segments left the database. The row, its
  boundary, street length, slug, places and neighbours stay.
- A city is archivable when its streets are stored, no run was matched on them, no runner linked it, and no import of
  it waits. `AreaRepository.archiveCityStreets` checks this again with the city's row locked, then deletes its segments
  (their twins with them) and marks it, in one transaction.
- Before its streets go, everything its pages show (figures, street map, the three loops) is computed once more and
  kept in the bucket for good (`freeze`, ADR 0088). A city whose pages could not be kept keeps its streets.
- `areas.archived_street_count` (migration 0040) keeps how many named streets the city had, written in that transaction.
  The hub, the sitemap, the département pages, the rankings and the generator only list a city from 20 named streets on
  (`MIN_STREETS_TO_INDEX`), and an archived city has none left to count. It is cleared with the mark.
- An archived city counts as not imported (`hasStreetsImported`, `enqueueMissing`): a runner's run there queues it,
  and its import, which writes the row again, clears the mark. When an import completes, what its pages kept is
  dropped (`forgetCityPages`), so they show the new streets.
- `GET /api/internal/cron/archive-city-streets?limit=N`, with the cron secret, queues the N smallest archivable cities,
  one job each; `?city=<id>` archives one. It is run by hand, not on a schedule.

## Consequences

- Removing 1,812 cities frees about 1.7 GB of segments; the database falls to about 0.4 GB once `street_segments` is
  rewritten (`VACUUM FULL`, which locks the table for a few minutes).
- A runner arriving in an archived city waits for its import, seconds from the street cells, as in any city not yet
  imported. Their runs there are matched after it, as before.
- A kept city's plans read its neighbours' streets along the boundary from the database; an archived neighbour's are
  gone until it is imported again.
- `pnpm osm:import-city` (local, without the bucket) imports a city again without dropping its frozen pages: they keep
  the old figures until the next import through the queue.

## Amendment, 25 December 2026

The first version kept no street count. `citySelect` counted an archived city's segments, found none, and the city left
the hub, the sitemap, its département page and the generator: on 24 December the hub listed 188 cities, against 684 on
13 December, while the pages themselves still answered. Their loops left the sitemap with them.

- Cities archived before migration 0040 get their count from their frozen page, through
  `GET /api/internal/cron/backfill-archived-street-counts`, run by hand with the cron secret. It writes nothing without
  `write=1`, only ever fills an empty count, and leaves the streets archived. The steps are in
  [the runbook](../runbooks/list-archived-cities-again.md).
- An archive job delivered twice no longer freezes the pages of a city whose streets are already gone.
- Parks and watersides are not read for an archived city: they are measured on its streets.
- `PUBLIC_CACHE_VERSION` must not be bumped while cities are archived: frozen pages are found under it, and their streets
  are no longer there to compute them again.

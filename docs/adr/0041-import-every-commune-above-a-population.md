# 41. Import every commune above a population

Date: 2026-12-09

## Status

Accepted. Amended by [ADR 0084](0084-import-communes-ahead-and-measure-street-offsets-after-matching.md): the queued communes are imported at once, by hand.

## Context

City pages (ADR 0037) exist only for cities a runner has run through: about 140. People search "courir à {ville}"
for every town, and a page with figures, loops and a ranking needs the town's streets imported first. Importing every
French commune would cost gigabytes of storage and days of Overpass calls, and must never delay a runner's own city
(`docs/marketing/seo-geo-brief.md`, phase 4; storage figures in `docs/audit/2026-11-data-audit.md`).

## Decision

- **Communes above a population threshold**, started at 20,000 residents (about 480 communes). Populations come from
  OSM's `population` tag, read département by département with a tags-only Overpass query (`fetchCommunes`).
- **A script, run by hand**: `pnpm osm:enqueue-france-communes --min-population N [--max-db-gb G] [--dry-run]`
  prints the communes, the street length and storage they should add (≈ 1.2 m of street per resident, ≈ 13 kB per
  street km), and the database size before and after; it queues nothing past `--max-db-gb`. Lowering the threshold
  later is the same command.
- **Runners first.** Bulk jobs are queued at priority -1, below every runner's city (1 and up); a runner who runs
  through a queued commune raises its priority.
- **Polite to Overpass**: the queue claims a bulk job only while fewer than 200 cities started importing in the last
  day (`BULK_IMPORTS_PER_DAY`, counted from `areas` because finished jobs leave the queue). `hasWork` follows the same
  rule, so the cron watchdog does not start hops for jobs that must wait.
- **Prepared every night**: a cron (`/api/internal/cron/warm-city-pages`, 03:00 UTC) fills the day's cache with the
  60 largest cities' figures and loops, so the first visitor or crawler never waits for Paris's loop.
- **The hub lists the 30 largest cities and a directory of départements**; each département page lists all of its
  cities.
- **One sitemap index** (`/sitemap-index.xml`) lists every sitemap (one per page family since [ADR 0116](0116-one-sitemap-per-page-family-and-nearest-cities-apart.md)); `robots.txt` points to it alone.

## Consequences

- The database grows with each tier; check the dry run before lowering the threshold.
- Imports of this kind take days; pages appear as communes finish.
- Arrondissements and English pages remain for later.

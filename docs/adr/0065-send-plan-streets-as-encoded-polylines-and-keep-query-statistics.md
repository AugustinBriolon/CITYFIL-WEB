# 65. Send plan streets as encoded polylines, load a city's streets once, and keep query statistics

Date: 2026-12-14

## Status

Accepted. Amends [ADR 0041](0041-warm-the-largest-city-pages-each-night.md) on what the nightly warming reads from
the database.

## Context

Neon bills the bytes the database sends out. From 1 to 14 December 2026 it counted about 51 GB of public network
transfer for this project, 32 GB of it on 11 December alone, with single hours above 4 GB.

What was measured on 14 December:

- `loadPlanSegments` sends a whole city's streets to the planner on every plan, each as `ST_AsGeoJSON(path, 6)`.
  For the largest city (Helsinki, 142,184 segments) the geometry alone is 17.1 MB per plan.
- The nightly warming plans a 5, a 10 and a 15 km loop for each of the largest cities, and each loop loaded the same
  streets again. The 03:00 UTC hour sent 230 to 515 MB a night, growing with the cities imported.
- `pg_stat_statements` is emptied whenever the database goes to sleep, which it does after five idle minutes. On the
  14th it only held what had run since 22:00, so no hour of the past two weeks could be tied to a query.

## Decision

We send a street to the planner as an encoded polyline, keep a city's streets in memory for the loops planned
together, and copy the database's query statistics into a table before they are lost.

- **Encoded polylines.** `loadPlanSegments` selects `ST_AsEncodedPolyline(path, 6)` and decodes it with
  `@mapbox/polyline`, already a dependency. Six decimals are kept, as before. Helsinki's geometry goes from 17.1 MB
  to 3.2 MB (5.4 times less).
- **One load per city.** The public city repository keeps the last city's newcomer streets for five minutes
  (`NEWCOMER_STREETS_TTL_MS`), keyed by city and start. The three loops of a city read the database once. The
  planner already keeps its preparation of the same streets (ADR 0064), so that is done once too.
- **Query statistics.** A new table, `query_stats`, receives at every watchdog tick (every 30 minutes, ADR 0057)
  the 30 costliest queries in time and the 30 returning the most rows, from `pg_stat_statements`. A query has one
  row per waking of the database, holding its latest totals. Rows are kept 30 days. The texts are normalized by
  Postgres: constants are replaced by `$n`, so no runner's value is stored.

## Options considered

### Option A — Keep GeoJSON, cache the loaded streets outside the database

Store each city's streets in Vercel's runtime cache or in Blob storage and read them from there. It removes the
transfer entirely for repeated plans. It adds a second copy of the streets to invalidate at every import, at every
approved street report and for every runner's own covered streets. Rejected as a first step: the format change
gives most of the gain with a two-line query change.

### Option B — TWKB instead of encoded polylines

`ST_AsTWKB` measured 15 bytes a segment against 16 for a polyline. It is binary, needs a decoder the project does
not have, and travels as `bytea`, which the text protocol doubles in size. Rejected.

### Option C — Plan the three loops of a city in one cached call

One cache entry per city holding its three loops, so the streets are loaded once by construction. A visitor who
opens one loop of a city nobody warmed would wait for three plans (about 20 s each for the largest cities).
Rejected.

### Option D — Export database metrics to an observability service

Neon can export metrics and logs to a third party. It costs a subscription and a plan upgrade for ten runners.
Rejected: a table filled by a cron that already runs is enough to attribute a spike.

### Option E — Encoded polylines, a short-lived memory of the last city, a snapshot table (chosen)

The smallest change that addresses each measured source.

## Consequences

### Positive

- A plan of the largest city receives 3.2 MB of geometry instead of 17.1 MB.
- The nightly warming loads each city's streets once instead of three times.
- The next transfer or compute spike that lasts longer than a tick can be tied to its queries in `query_stats`.

### Negative

- An instance that planned a city's page holds its streets for up to five minutes: tens of megabytes for the
  largest cities.
- The memory holds one city. Two cities planned in turns on the same instance reload each time.
- A waking of the database that starts and ends between two ticks leaves no row in `query_stats`.
- `pg_stat_statements` counts rows, not bytes: the transfer of a query is estimated from its rows.

### Neutral

- Decoding stays in JavaScript. PostGIS's own `ST_LineFromEncodedPolyline` loses digits at six decimals (it gave
  different points for 141,194 of Helsinki's 142,184 segments), while its encoder is exact.
- The encoder and GeoJSON round a coordinate differently in rare half cases: 4 of Helsinki's 544,375 points move
  by 0.000001° (about 0.1 m). Two streets meeting at a point are still rounded alike.
- The transfer from a development machine reading the production database is not addressed here.
- The result is read on Neon's own hourly `public_network_transfer_bytes` over the seven days after deployment.

## References

- [ADR 0041](0041-warm-the-largest-city-pages-each-night.md), [ADR 0056](0056-keep-crawlers-from-replanning-city-loops.md),
  [ADR 0057](0057-run-the-pipeline-watchdog-every-thirty-minutes.md),
  [ADR 0064](0064-aim-loop-searches-and-prepare-streets-once.md)
- `src/server/repositories/coverage-repository.ts`, `src/server/repositories/public-city-repository.ts`,
  `src/server/repositories/query-stats-repository.ts`

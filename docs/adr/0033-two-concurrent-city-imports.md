# 33. Two concurrent city imports and bigger import steps

Date: 2026-12-02

## Status

Accepted. Amends the last consequence of [ADR 0028](0028-queue-draining-import-hops-and-a-cron-watchdog.md) ("imports
stay one at a time"). Amended by [ADR
0081](0081-ask-overpass-only-for-the-city-and-pair-twins-without-a-nested-loop.md): a cell asks only for the part of it
inside the city, and one import holds two requests at most. Amended by [ADR 0085](0085-ask-overpass-a-dozen-times-per-city-and-pair-twins-through-a-grid.md): the two slots of an instance are shared by every import of a process.

## Context

A new runner waits for their cities' streets before the map shows any coverage. Every city in the shared queue was
imported one after another: one drain at a time across all runners, a 300 ms pause after each Overpass cell, runs
rematched 8 per transaction, and the Strava history fetched one page of 200 activities per hop.

A local run on 2026-12-02 (public Overpass, local PostGIS, Paris, Lyon, Colombes and La Garenne-Colombes) took
438 s for the four cities: 9 Overpass cells at about 3.5 s each (32 s), the 300 ms pauses (3 s), and about 400 s of
PostGIS work (clipping and splitting each cell, then pairing twin carriageways when a city finishes). Matching a run
took about 140 ms. A single import runs one statement at a time, so the database's other cores and Overpass sit idle
while it works.

The public Overpass instances limit each IP to a couple of concurrent query slots rather than a request rate, and
answer `429` when they are full; the client already retries on `429` after a wait. Nominatim's one request per second
is unaffected by any of this.

## Decision

- **Two imports at once.** `claimNext` takes a transaction-scoped advisory lock and claims a city only while fewer
  than `MAX_CONCURRENT_IMPORTS` (2) jobs are `importing`. `SKIP LOCKED` was already keeping two claimers off the same
  city; the lock makes the cap exact when they race for the last slot. A drain that finds every slot taken stops.
- **Start a drain whenever a slot is free.** The cities hop, the cron watchdog and `/api/mobile/me` used to start a
  drain only when no import ran; they now ask `hasImportSlot()`. An extra drain costs one claim query.
- **No pause between Overpass cells.** One import sends one query at a time, so two imports use at most the two slots
  an instance grants an IP.
- **32 runs per matching transaction** instead of 8: about 5 s per batch, a quarter of the hops for a long history.
- **Five Strava pages per history hop after the first.** The first hop still returns after one page so the app shows
  traces at once; the following ones take 1,000 activities each. The number of Strava requests is unchanged.

## Options considered

- **Parallel cells inside one city.** Same Overpass load, but two writers on one city's tiles and a finishing step
  that must wait for both: more code for the same gain.
- **Three or more imports.** A third query would wait for a slot or get a `429`, and would add to the shared database
  load.
- **A self-hosted Overpass instance.** Removes the policy limit, but costs money; left for later.

## Consequences

- A runner whose cities sit behind another runner's no longer waits for them all: the second slot picks them up.
- Two drains can run at once, each still within 170 s (`DRAIN_BUDGET_MS`).
- `notify` still waits for every running import, as before (`hasImportRunning`).
- Two imports load the shared Neon compute twice as hard while they run; if the app's own queries slow down, or the
  public instances start refusing us, lower `MAX_CONCURRENT_IMPORTS` to 1: the rest still applies.
- The pauses were about 1 % of an import; dropping them is a small gain, kept because nothing needs them.
- Measured the same way after the change, with two drains: 253 s for the four cities instead of 438 s, and 48 ms per
  matched run in batches of 32. That run was pessimistic: Overpass answered each cell in about 40 s instead of 3.5 s,
  and the machine was heavily loaded.

## References

- `src/server/repositories/city-import-queue-repository.ts` (`claimNext`, `hasImportSlot`, `MAX_CONCURRENT_IMPORTS`)
- `src/server/pipeline/pipeline-hop.ts` (`planAfterCitiesHop`), `src/server/services/pipeline-watchdog.ts`
- `src/server/services/city-tile-import-service.ts`, `src/server/repositories/coverage-repository.ts`
- `src/server/services/run-sync-service.ts` (`HISTORY_PAGES_PER_HOP`)
- `tests/integration/city-import-queue.test.ts`

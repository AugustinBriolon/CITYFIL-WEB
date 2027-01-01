# 52. Match runs on their full trace

Date: 2026-12-11

## Status

Superseded by [ADR 0115](0115-stop-keeping-strava-full-traces.md). Amends [ADR 0008](0008-street-coverage-from-osm-with-postgis.md): streets inside a runner's Strava privacy
zone are now credited. Amended by [ADR 0053](0053-run-the-pipeline-watchdog-every-ten-minutes.md) (ten full traces
every 10 minutes).

## Context

A runner reported a street next to their home shown as never run although they had run all of it. Measured
read-only on that runner's 189 runs on 2026-12-11:

- 125 of the 127 runs passing near the street start or end 150 to 450 m from it, never on it: the signature of
  Strava's hidden start and end. `summary_polyline`, the only trace stored since ADR 0008, is cut there.
- On one of those runs the summary is 9,451 m long and starts 230 m from the first GPS point; `map.polyline` of the
  same activity's details (`GET /activities/{id}`, read with the runner's own `activity:read_all` token) is 10,094 m
  long and starts 1 m from it. The full GPS stream is 10,144 m: the detailed polyline is the whole run.
- The matching rule itself holds. Of the 85 street pieces of the runner's home city whose best run touches 50 to 85 %,
  61 are crossings, rightly refused, and 4 are run along. Moving the thresholds would let crossings in for almost
  nothing.

Every read of covered streets and traces is for the signed-in runner alone (`getCoveredStreets`,
`getUncoveredStreets`, `listRunPartsInArea`); other runners only see percentages and ranks.

## Decision

We will store the detailed polyline of each run in `activities.full_polyline` and match a run against streets on its
summary and full traces together.

- The webhook already reads the activity's details: it now keeps `map.polyline`. No extra request.
- Runs imported from the activity list have no detailed polyline. `FullTraceService.fetchMissing` reads their
  details, one request per run, and stops at Strava's rate limit; `pnpm coverage:backfill-full-traces` runs it.
  Null means "details not read yet", empty "read, Strava had none", so a run is asked for once.
- The corridor is the buffer of both traces. The full trace alone took back 25 pieces the summary had earned, where
  the two differ by a few metres; together nothing earned is lost.
- The full trace is used for matching only. Traces drawn in the apps stay the summary, and no endpoint serves it.

## Options considered

### Option A — Detailed polyline of the activity, matched with the summary (chosen)

One request per run, on an endpoint and a schema already in use, and none for new runs. Replayed on the reporting
runner: 6,696 fully covered pieces before, 6,907 after, 212 gained, the reported street covered
end to end. The one piece no longer covered is a pedestrian way that stopped counting for coverage. None of the
1,892 pieces of the home city that no trace comes within 60 m of is covered.

### Option B — Full GPS stream (`/activities/{id}/streams`)

The exact points, about seven times more of them than the detailed polyline for 50 m more on a 10 km run. It needs
a new client call and schema and costs the same request. Rejected: no street is gained over the detailed polyline.

### Option C — Loosen the matching thresholds

It does not reach the hidden streets, which no stored trace touches at all, and it credits crossings. Rejected.

### Option D — Keep the limitation

What ADR 0008 chose when coverage was a side feature. The streets around home are the ones a runner runs most and
checks first: leaving them uncovered reads as a broken product.

## Consequences

- A runner's home streets count, for runs received by webhook from now on and for older ones once backfilled.
- The database now holds where each run really starts and ends, which Strava hides from other athletes. It must
  never be drawn, served or matched for anyone but its runner. The privacy policy says so.
- History imported from the activity list gets its full trace in the background: the minute cron reads five a tick
  (`FULL_TRACES_PER_TICK`, 75 a quarter hour against Strava's read limit of 200), so a new runner's 500 runs take
  under two hours. A history over ~1,500 runs meets the daily limit of 2,000 and finishes the next day. The 1,484
  activities stored on 2026-12-11 were backfilled by the script that day: 1,501 pieces gained across six runners,
  none lost.
- A rematch can no longer be said to "only read stored data" for a run without its full trace: the result depends
  on whether the backfill has run.

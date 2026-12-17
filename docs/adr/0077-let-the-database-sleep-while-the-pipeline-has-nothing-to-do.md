# 77. Let the database sleep while the pipeline has nothing to do

Date: 2026-12-17

## Status

Accepted. Changes the 30-minute watchdog of [ADR 0057](0057-run-the-pipeline-watchdog-every-thirty-minutes.md) and
[ADR 0073](0073-run-background-work-from-a-job-queue-on-cloudflare.md).

## Context

Neon bills compute for every minute the database is awake, and keeps it awake five minutes after its last query.
The pipeline tick ran every 30 minutes and always queried the database, so it woke it 48 times a day: on
17 December 2026 Cityfil used about 6 compute hours a day, most of its Neon bill, while its runners were mostly asleep.
Most ticks found little to do: a backlog of 1,317 bulk communes (ADR 0041) imported 50 a day, and eight cities that
Overpass refused, retried on their own back-off.

What runners see never waited for the tick: a run arrives by the Strava webhook, a sync and a first import chain
their own hops, the app reads the database directly. The tick only restarts dead chains and does background
catch-up (full traces of runs imported from Strava's list, bulk imports, parks and watersides).

## Decision

- The watchdog says whether work is left (`runPipelineWatchdog` returns it, the route answers `x-more-work`).
- The job queue (`cloudflare/jobs.mjs`) decides each tick without the database: after a tick with nothing left it
  skips the next ticks for 3 hours (`IDLE_PIPELINE_MS`); with work left, the next tick runs as before.
- Anything that may need the watchdog brings it back at once: any job that fails (a dead chain of hops), and a sync
  that brought runs from Strava's list, which now runs the tick right away (`runPipelineNow`) so their full traces
  arrive while the runner is in the app instead of up to 30 minutes later.
- The 18:00 reminder (ADR 0076) gets its own schedules (16:00 and 17:00 UTC; the service keeps the one at 18:00 in
  Paris), so it never depends on a resting tick.
- The bulk backlog was imported once by hand (`pnpm osm:import-queue --ignore-daily-cap`, one Overpass call every
  5 seconds), instead of 26 more days of ticks.

## Options considered

### Option A — Rest while idle, decided outside the database (chosen)

The tick's decision costs nothing (Durable Object storage). Runner-facing paths are unchanged or faster.

### Option B — Run the tick every 2 hours

Simple, but every chain that dies waits up to 2 hours, and the backlog work would still wake the database 12 times
a day whether or not there is any.

### Option C — A nightly batch window for background work

Cheaper per minute of work, but useless once the backlog is gone, and it leaves the tick waking the database all day.

## Consequences

### Positive

- An idle day wakes the database about 8 times for the watchdog instead of 48, plus the nightly page warm-up and the
  evening reminder.
- Full traces after a sync arrive right away.

### Negative

- A chain of hops that dies without a failed job (a Worker evicted mid-hop) is restarted up to 3 hours later
  instead of 30 minutes.

### Neutral

- Proof: Neon's daily `compute_unit_seconds` for the project over the next 7 days, against about 22,000 a day before.

## References

- `cloudflare/jobs.mjs`, `src/server/services/pipeline-watchdog.ts`, `src/server/jobs/job-queue.ts`
- [ADR 0041](0041-import-every-commune-above-a-population.md) for the bulk communes.

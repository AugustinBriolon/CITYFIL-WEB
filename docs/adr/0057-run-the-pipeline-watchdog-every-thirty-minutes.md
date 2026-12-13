# 57. Run the pipeline watchdog every thirty minutes

Date: 2026-12-13

## Status

Accepted. Supersedes [ADR 0053](0053-run-the-pipeline-watchdog-every-ten-minutes.md).

## Context

ADR 0053 moved the watchdog cron (`GET /api/internal/cron/pipeline`) from every minute to every 10 minutes so the
Neon compute could sleep. It still sleeps little: on the Launch plan Neon suspends a compute only after 5 idle
minutes, and that delay cannot be changed (only the Scale plan, at twice the compute price, allows 1 minute).
Each tick wakes the database for a few seconds and keeps it up 5 minutes more. On the night of 2026-12-12 to
2026-12-13, with no runner active, Neon billed 500–800 CU-seconds an hour: about 33 minutes awake in every hour,
six ticks of five and a half minutes.

Since [ADR 0054](0054-deliver-pipeline-hops-through-vercel-queues.md) a hop that fails is delivered again by
Vercel Queues, and [ADR 0055](0055-one-live-pipeline-chain-per-runner.md) keeps one live chain per runner. The
watchdog only restarts a hop given up after five deliveries, revives stalled imports and reads full traces.

## Decision

- The watchdog runs every 30 minutes (`*/30 * * * *` in `vercel.json`).
- `FULL_TRACES_PER_TICK` goes from 10 to 30, so the full-trace backfill keeps its pace: at most 1,440 reads a day,
  30 in one burst, under Strava's limits of 200 a quarter hour and 2,000 a day.

## Options considered

### Option A — Every 30 minutes (chosen)

The database is awake about 12 minutes an hour when nobody uses the app, instead of 33. A hop given up by the
queue waits at most 30 minutes for the cron.

### Option B — Every hour

About 6 minutes awake an hour, but a runner whose chain was given up could wait an hour, and the full-trace
backfill would need 60 reads in one burst.

### Option C — Scale plan with a 1-minute suspend delay

Keeps the 10-minute cron and sleeps most of the time, but compute costs $0.222 per CU-hour instead of $0.106, more
than the savings at this size.

## Consequences

### Positive

- Expected Neon compute at night drops by about 60%. To be confirmed on Neon's hourly consumption.

### Negative

- A chain given up after five deliveries, or a stalled import, is restarted within 30 minutes instead of 10.
- When no runner's chain drives it, the street queue is drained every 30 minutes; bulk commune imports are capped
  at 50 a day anyway.

### Neutral

- The nightly snapshot (02:00 UTC) and the city pages warm-up (03:00 UTC) still wake the database once each.

## References

- `vercel.json`, `src/server/services/pipeline-watchdog.ts`, `src/app/api/internal/cron/pipeline/route.ts`
- Neon hourly consumption, project `nameless-forest-10413167`, 2026-12-12 to 2026-12-13

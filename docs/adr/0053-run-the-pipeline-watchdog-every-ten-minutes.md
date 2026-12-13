# 53. Run the pipeline watchdog every ten minutes

Date: 2026-12-11

## Status

Accepted. Amends [ADR 0028](0028-queue-draining-import-hops-and-a-cron-watchdog.md) (cron cadence) and
[ADR 0052](0052-match-runs-on-their-full-trace.md) (full traces per tick). Superseded by
[ADR 0057](0057-run-the-pipeline-watchdog-every-thirty-minutes.md) (every 30 minutes, thirty full traces a tick).

## Context

ADR 0028 made Vercel call `GET /api/internal/cron/pipeline` every minute so a dead chain of hops is restarted
within a minute. Every call queries Postgres, even when nothing is pending, and Neon suspends a compute only after
five idle minutes. Since that cron shipped on 2026-11-26 the production compute has never slept: Neon billed
21,600–25,700 CU-seconds a day (0.25 CU around the clock), against 0–5,000 before, including the days of December
when no city was imported. That is about $0.64 a day, about $20 a month on the Launch plan, while the app has a
handful of beta runners.

The cron is a fallback. A runner's own sync, the Strava webhook and `GET /api/mobile/me` start the work themselves;
the cron only matters when their chain died.

## Decision

- The watchdog runs every 10 minutes (`*/10 * * * *` in `vercel.json`). Each tick still drains the street queue
  for up to 170 s and picks up ten pending runners.
- `FULL_TRACES_PER_TICK` goes from 5 to 10, so the full-trace backfill keeps a useful pace: 15 reads a quarter hour
  and at most 1,440 a day, under Strava's limits of 200 and 2,000.

## Options considered

### Option A — Every 10 minutes (chosen)

The compute can sleep about half the time; one line of configuration. A dead chain waits up to 10 minutes.

### Option B — Every 15 or 30 minutes

Saves more (the compute would sleep most of the time) but a runner whose first analysis stalled could wait half an
hour, which beta testers would notice.

### Option C — Keep every minute, but check for work outside Postgres

A flag in Global Config or a KV store, set when work is queued, would let an idle tick skip the database. It adds a
store, a second source of truth that can disagree with the queue, and code on every enqueue path, to save a few
dollars a month.

### Option D — Keep every minute

Restarts are fastest, and the compute costs about $20 a month for almost nothing on most days.

## Consequences

### Positive

- The compute sleeps between ticks when nothing runs: expected Neon compute drops by roughly half (about $9–10 a
  month at the December rate). To be confirmed on Neon's daily consumption.

### Negative

- A chain that died is restarted within 10 minutes instead of one.
- When no runner's chain drives it, the street queue drains for 170 s every 10 minutes instead of every minute:
  about a quarter of the cron's previous throughput.
- A new runner's history of 500 runs gets its full traces in about 8 hours instead of under two.

### Neutral

- Vercel no longer needs a Pro plan for this cron's cadence alone.

## References

- `vercel.json`, `src/app/api/internal/cron/pipeline/route.ts`, `src/server/services/pipeline-watchdog.ts`
- Neon consumption history, project `nameless-forest-10413167`, 2026-11-15 to 2026-12-11

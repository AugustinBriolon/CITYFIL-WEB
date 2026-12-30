# 76. Remind quiet runners from day four, every three days

Date: 2026-12-17

## Status

Accepted. Supersedes [ADR 0075](0075-remind-quiet-runners-once-with-the-city-closest-to-finished.md). What a reminder
says is replaced by [ADR 0109](0109-remind-quiet-runners-of-a-win-within-one-run.md).

## Context

ADR 0075 reminded a quiet runner once, after 10 days without a run. Most runners go out once or twice a week: by day
10 the habit is already gone, and one reminder is easy to miss. The owner asked for an earlier first reminder and a
few follow-ups, without harassing anyone.

## Decision

The first reminder goes out on day 4 without a run, then every 3 days while the runner stays quiet, and none once the
last run is more than 14 days old: days 4, 7, 10 and 13 at most, at the 18:00 Paris tick. The next run starts a new
spell. A runner already quiet for longer than 14 days when this ships still gets one reminder.

Everything else of ADR 0075 stands: the city closest to finished, `users.nudged_at`, `notifyRunner`.

## Options considered

### Option A — Day 4, every 3 days, give up after day 14 (chosen)

Up to four reminders per spell, spaced enough not to read as nagging. No new column: `nudged_at` and the last run's
date decide everything.

### Option B — Day 4, every 2 days, no end

Closer to the request, but a runner who stopped for good would get a push every other day forever, which is the
fastest way to have notifications turned off for the "+X conquered" pushes too.

### Option C — Keep one reminder at day 10

Least intrusive, but too late for a weekly runner.

## Consequences

### Positive

- A weekly runner who skips a week hears from Cityfil before the habit is lost.

### Negative

- Up to four pushes per spell; whether that helps or annoys is not measured yet (no record of pushes opened).

### Neutral

- `listQuietRunners` takes a window (`quietSince`, `remindedBefore`, `givenUpBefore`) instead of a single date.

## References

- `src/server/services/quiet-runner-service.ts` (`QUIET_DAYS`, `REMIND_EVERY_DAYS`, `GIVE_UP_DAYS`)

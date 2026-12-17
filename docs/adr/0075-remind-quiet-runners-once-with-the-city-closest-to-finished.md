# 75. Remind quiet runners once, with the city closest to finished

Date: 2026-12-17

## Status

Superseded by [ADR 0076](0076-remind-quiet-runners-from-day-four-every-three-days.md).

## Context

Runs reach Cityfil by themselves: the Strava webhook stores each one about an hour after it starts and
`announceRun` already pushes "+X conquered in <city>" to its author. What was missing is the other half of retention:
a runner who stops running hears nothing, and opening the app is the only reason left to come back. Production shows
it (17 Dec 2026): ten runners, six with a phone that takes notifications, and several with no new run in two to four
weeks.

Since runs arrive without the app, "hasn't synced for a long time" means "hasn't run": the reminder is about running,
not about syncing.

## Decision

The 30-minute pipeline cron calls `remindQuietRunners`. At its 18:00 Paris ticks it finds runners with a device whose
last run (Strava or recorded in the app) started more than 10 days ago and who were not reminded since that run
(`users.nudged_at`, migration 0032), marks them, then pushes:

- the city under way with the fewest metres left: "🏁 Only 2.2 km left to finish Saint-Mandé", opening that city;
- or, with no city under way, a generic "👟 Your streets are waiting", opening the map.

One reminder per quiet spell: the next run starts a new spell, so a runner is never reminded twice in a row.

## Options considered

### Option A — One goal-based reminder per quiet spell (chosen)

Concrete and rare. A goal with metres left is a reason to run tonight; a generic "we miss you" is not. Needs one
nullable column.

### Option B — Reminders on a schedule (every 7 days while quiet)

More pushes, more reach. Repeated pushes to someone who stopped train them to mute the app, which also silences the
"+X conquered" and "you were passed" pushes that work. Rejected until opens per push are measured.

### Option C — "Reconnect Strava" when the sync stalls

Runs stop arriving when Strava access is lost, which looks the same as not running. Strava access loss is already
handled by the webhook (deauthorization deletes the account), so this was left out.

## Consequences

### Positive

- A runner who stops gets one concrete goal 10 days later, at an hour an evening run is still possible.
- `notifyRunner` (`src/server/push/notify-runner.ts`) now holds the device loop that `announceRun` used inline.

### Negative

- Everyone is reminded on Paris time (all testers are in France); the device's time zone is needed once runners
  elsewhere join.
- Nothing records that a push was sent or opened, so the effect on retention is not measured yet.

### Neutral

- Migration 0032 only adds a nullable column; it is applied by hand on production before the deploy.

## References

- `src/server/services/quiet-runner-service.ts`, `src/server/repositories/user-repository.ts` (`listQuietRunners`)
- [ADR 0065](0065-send-plan-streets-as-encoded-polylines-and-keep-query-statistics.md) for the pipeline cron.

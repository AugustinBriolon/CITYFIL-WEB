# 91. Import runs from Apple Health

Date: 2026-12-22

## Status

Accepted

## Context

Without Strava, a run reaches Cityfil only if it is recorded in the app, and by 21 December 2026 no runner had done so:
they record with a watch. Apple Health holds an Apple Watch run with its full GPS route and timestamps, and an app may
read it with the runner's permission.

## Decision

- The iOS app reads running workouts that have a route and sends them in batches to `POST /api/mobile/runs/health`
  (20 runs and 40,000 points at most). Workouts Strava wrote to Apple Health, and those typed by hand, are left out by the app.
- They are stored like runs recorded in the app (`source = 'cityfil'`, negative ids, ADR 0066), with
  `external_id = health-<workout uuid>`, and are never copied to Strava.
- **One run, one row.** Two runs of a runner are the same when they share at least half of the shorter one's time. A run
  Cityfil already holds wins over a later copy, from Health or Strava. A run imported from Strava is replaced by its Health version,
  which keeps the Strava name: the same run, from a source that is Cityfil's own.
- A batch says what it is: `new` runs are matched and announced at once; `history` is stored in silence and matched by
  the pipeline; `history-end` also promises the "your map is ready" notification.

## Consequences

- A runner can fill their map with years of runs without a Strava account.
- Watches that do not write their route to Apple Health bring nothing this way.
- A Strava run edited after its Health version replaced it no longer changes in Cityfil.
- Someone running with two devices at once has one run, not two.

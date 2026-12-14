# 66. Store runs recorded in the app

Date: 2026-12-15

## Status

Accepted

## Context

The iPhone app records runs, but until now the server only turned a finished run into a GPX file, uploaded it to the
runner's Strava account and imported the activity Strava created. Cityfil kept nothing of its own: a runner without a
linked Strava account, or whose token lacks `activity:write`, could not save a run at all (the app kept it queued
and asked them to reconnect), and every run Cityfil shows came from Strava.

Cityfil is to become usable without Strava, with a sign-in of its own to follow. That needs runs it stores itself,
first. `activities` is keyed on the Strava activity id (`strava_activity_id`, a bigint), read by about twenty
queries, the coverage matching among them.

## Decision

We store a run recorded in the app as an `activities` row of its own, before and independently of any Strava copy:

- A new `source` column says where a run comes from: `strava` (every existing row) or `cityfil`.
- A recorded run takes its id from the `recorded_run_ids` sequence, which counts down from -1. Strava ids are
  positive, so the primary key and every query on it stay as they are.
- Its figures are computed on the server from the points (`summarizeRecordedRun`): distance and moving time inside
  each segment, the climb past 3 m of GPS noise. Its full trace is the recorded one, so ADR 0052's job never asks
  Strava for it.
- The upload is idempotent per runner and external id (`planet-run-<clientRunId>`, a partial unique index): a
  retried upload answers the id already given.
- When a Strava account with write access is linked, a copy is still uploaded, best effort. When that copy comes back
  through the webhook or a sync, `upsertMany` skips it by its external id, so the run counts once.
- Matching, notifications and badges after a new run are shared with the webhook (`storeAndAnnounceRun`).

The upload answers `ready` at once with the stored id. Apps that still poll `GET /api/mobile/runs/upload/:id` keep
working.

## Options considered

### Option A — Own rows in `activities` with negative ids (chosen)

- Pros: one table, so coverage, rankings, the globe and account deletion treat recorded runs like any other; one
  additive migration; no change to the primary key.
- Cons: the column name `strava_activity_id` now also holds ids that are not Strava's; anything that sends an
  activity id to Strava must check `source` first.

### Option B — A separate `recorded_runs` table

- Pros: clean names, no mixed ids.
- Cons: every query over runs (coverage matching, stats, rankings, the globe) becomes a union of two tables.

### Option C — Re-key `activities` on a surrogate id

- Pros: the cleanest model.
- Cons: rewrites the primary key and its references on 1,718 production rows and every query using it, for no gain
  the negative range does not already give.

### Option D — Keep uploading to Strava only

- Pros: no work.
- Cons: a runner without Strava write access cannot save a run, and Cityfil cannot work without Strava.

## Consequences

### Positive

- A runner can save a recorded run without Strava, or with a token lacking `activity:write`: the app no longer asks
  them to reconnect.
- A recorded run is matched against streets as soon as it is uploaded, without waiting for Strava to process it.
- Deleting a run on Strava no longer removes it from Cityfil when it was recorded in Cityfil.

### Negative

- Runs recorded before this change exist only as their Strava copy (`source = 'strava'`); they are not migrated.
- Climb is computed from phone GPS altitude, which is rougher than a barometric watch.
- An activity id is negative for recorded runs: code linking to `strava.com/activities/<id>` must check `source`.

### Neutral

- Migration 0031 is additive: a column with a default, a sequence and a partial unique index. It reached production
  on 2026-12-14 together with 0030, before this code shipped, and is kept as applied.

## References

- ADR 0052 (full traces), ADR 0047 (activity provenance)
- `src/server/services/run-upload-service.ts`, `src/server/runs/recorded-run-summary.ts`,
  `src/server/services/new-run-effects.ts`

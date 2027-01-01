# 114. Read Strava runs again every week

Date: 2027-01-01

## Status

Accepted by the owner.

## Context

Strava's API Policy (6.2) lets its data be cached for seven days. Cityfil stores a run once and only hears of a change by
webhook: one that never comes leaves a run Strava no longer gives. Reading everything again must cost next to nothing.

## Decision

- **Each runner's Strava history is read again every six days**, a day early because the pipeline can rest for hours.
- **From the activity list**, 200 a request: 31 requests for 10 runners and 1,972 runs, measured on 1 January 2027.
- **On the pipeline's tick, two runners at a time**: the database is awake for it already, so there is no new schedule.
- **Only differences are written**: an edited run goes through the webhook's own path, five per runner at most, and one
  date is kept per runner (`strava_accounts.reviewed_at`).
- **Nothing is deleted.** A run Strava no longer gives is counted in `unconfirmed_runs`. The trial found none.

## Options considered

- **Read each run's details.** Also renews the full trace, but takes one request per run: 1,972 a week instead of 31.
- **Delete the raw data after seven days.** The strictest reading, but streets could no longer be matched again when a
  city is re-imported. Left open.

## Consequences

- **The full trace is not read again**: the list only carries the summary. An unchanged summary suggests it still stands,
  but does not renew it, so this part of 6.2 stays open.
- A runner whose grant Strava refuses stays due, and costs a call or two per tick until they come back or leave.

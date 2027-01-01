# 115. Stop keeping Strava full traces

Date: 2027-01-01

## Status

Accepted by the owner. Supersedes [ADR 0052](0052-match-runs-on-their-full-trace.md) and closes the point left open by
[ADR 0114](0114-read-strava-runs-again-every-week.md).

## Context

Strava lets its data be kept seven days. The weekly review renews the simplified trace of every run from the activity
list, 200 a request. The full trace, kept since ADR 0052 to credit the streets Strava hides around a runner's home, is on
each run's details only: renewing it takes one request per run.

Measured on 1 January 2027 in temporary tables, each runner matched again with and without it: 68 km of 2,757 go (2.5%),
0 to 4% by runner, and no finished city. Within 500 m of where a runner usually starts, 0 to 0.7 km go.

## Decision

- **Only the simplified trace is read, stored and matched.** The column goes (migration 0045).
- **Nothing earned is taken back**: finished cities, badges and conquered neighbourhoods are kept once recorded.
- Runs recorded in Cityfil or read from Apple Health are complete, and count the streets around home.

## Options considered

- **Read every run's details each week.** Loses nothing, but 2,000 requests a week for 10 runners does not grow.
- **Keep the full traces.** Against the seven days, and holds where each runner lives.

## Consequences

- A street inside a Strava privacy zone can read as never run, the complaint behind ADR 0052.
- New runs cost no second request, and matching builds its corridor from one line instead of two.

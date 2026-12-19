# 51. Flag runners whose history does not look like running

Date: 2026-12-11

## Status

Accepted. Amended by [ADR 0084](0084-import-communes-ahead-and-measure-street-offsets-after-matching.md): the street offset is measured after matching.

## Context

A drawn trace uploaded to Strava at a believable pace still earns streets and titles:
[ADR 0048](0048-plausible-runs-only-earn-street-credit.md) only refuses runs no person could have run, and the
provenance fields of [ADR 0047](0047-activity-provenance-and-an-admin-hold-on-rankings.md) are still empty in
production. An admin can hold a runner out of the rankings, but nothing tells them whom to look at.

Six candidate signals were replayed, read-only, on the 1,495 real activities of eight runners on 2026-12-10. The set
also held one account without Strava whose 11 runs are synthetic (the App Review demo account), which served as a
labelled positive.

| Signal                                                  | What honest runners showed                                                                      | Verdict |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------- |
| Median distance from trace points to the nearest street | 3.4 to 6.0 m per runner; none of 1,334 runs under 1 m; the synthetic account's 11 runs at 0.2 m | kept    |
| New street kilometres in a week                         | at most 41.3 km for a real runner (44.5 km for the synthetic account)                           | kept    |
| Speed of the trip between two consecutive runs          | at most 135 km/h over 1,487 trips                                                               | kept    |
| Share of never-run street in a run                      | 44 honest runs above 85 %                                                                       | dropped |
| New street kilometres in one run                        | an honest run reached 40.5 km                                                                   | dropped |
| Two runs overlapping in time                            | 4 honest pairs (a watch and a phone on one run)                                                 | dropped |

## Decision

We will show three signals per runner in the admin console and act on none of them automatically.

- **Drawn trace.** Each activity stores `street_offset_meters`, the median distance from its trace points to the
  nearest street, measured when the run is matched. Only points within 30 m of a street count, and fewer than 20 of
  them leave the figure null. A run under 1 m is flagged: a watch cannot record that, a route planner does it by
  construction.
- **Too much new street.** More than 75 km of never-run street in one calendar week.
- **Impossible trip.** More than 1,000 km/h between the end of one run and the start of the next, more than 20 km
  apart. An airliner flies about 900.

The limits live in `CHEAT_SIGNAL_LIMITS`. A flagged runner keeps every street, title and rank until an admin holds
or excludes them: with eight runners to calibrate on, a wrong automatic removal costs more than a slow manual one.

## Options considered

### Option A — Flag for an admin, three calibrated signals (chosen)

No honest runner of the replayed set is flagged, and a human reads the figure before anything happens to a runner.
It needs the admin to look.

### Option B — Remove flagged runners from the rankings automatically

Immediate, but the limits rest on eight runners. A false positive would take an honest runner off the board with no
one having looked, which is the outcome the anti-cheat work is meant to avoid.

### Option C — Wait for Strava's provenance fields

`manual`, `external_id` and `device_name` would say directly how an activity was made, but none has been observed
yet, and a cheater can upload a file that names a real watch.

## Consequences

### Positive

- The one synthetic account in production is flagged on all 11 of its runs; none of the seven real runners is.
- A drawn city no longer goes unnoticed, and the weekly limit bounds anyone who evades the first signal to roughly
  the pace of the fastest honest runner.

### Negative

- A cheater who adds a few metres of noise to a drawn trace defeats the first signal.
- The limits are calibrated on eight runners in France: a new kind of honest runner (a multi-day ultra, a runner on
  a very wide boulevard) could be flagged. That costs them nothing but an admin's look.
- Measuring the offset adds one nearest-street lookup per trace point to every match.
- The signals are recomputed from every match each time the admin page opens.

### Neutral

- Activities matched before this decision are measured once by `pnpm coverage:backfill-street-offsets`, which writes
  that one column and nothing else.
- Re-importing a city re-matches its runs and measures them again against the new streets.

## References

- [ADR 0047](0047-activity-provenance-and-an-admin-hold-on-rankings.md) — the hold an admin applies
- [ADR 0048](0048-plausible-runs-only-earn-street-credit.md) — runs no person could have run
- `src/lib/conquest/cheat-signals.ts`, `src/server/repositories/runner-signal-repository.ts`

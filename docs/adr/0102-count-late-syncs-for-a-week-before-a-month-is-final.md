# 102. Count late syncs for a week before a month is final

Date: 2026-12-25

## Status

Accepted. Amends [ADR 0046](0046-freeze-finished-months-of-the-season-board.md) and
[ADR 0101](0101-start-every-board-again-each-month.md).

## Context

A finished month was frozen at 00:05 UTC on the 1st. A run made on the 31st and synced on the 2nd, or received but not
matched yet at 00:05, never counted for its month. When the cron was missed, the first reader waited for the freeze.

## Decision

- `/api/internal/cron/freeze-season` runs at 00:05 and 12:05 UTC from the 1st to the 9th. Each run **replaces** the
  month's rows of `runner_season_results` from coverage, in one transaction.
- A month is **final** once written at or after noon UTC on the 8th (`finalFrom`): `frozen_at` says so, no new column.
  A week is what a Strava sync looks back (`RESYNC_OVERLAP_SECONDS`); the half day leaves time to match.
- While runs wait to be matched the final write is put off to the next cron, for a day at most.
- Champions of cities and neighbourhoods are recorded with the final write only: a crown is never taken back.
- Reading never computes: `getBoard` no longer freezes. `finalAt` tells the app that a month still takes late runs.
- Runners at 0 m are no longer stored: they are not ranked.

## Options considered

- **Compute the provisional month at each read.** Always fresh, but a scan of the month's coverage for every reader.
- **Rewrite a runner's row when a late run arrives.** Fresh at once, but one more thing for every import to do, all year.
- **Never close a month.** No run is ever lost, but a winner could lose a title months later.
- **Rewrite twice a day for a week (chosen).** At most 18 short jobs a month; a late run shows within 12 hours.

## Consequences

- A run received after the 8th counts for all time, not for its month.
- If every cron from the 8th to the 9th fails, `scripts/freeze-season.ts <YYYY-MM>` closes the month by hand.
- Months still change at midnight UTC, the same instant for everyone.

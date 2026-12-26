# 103. Names runners pick, and a month announced to everyone

Date: 2026-12-27

## Status

Accepted. Extends [ADR 0009](0009-city-rivalries-public-profiles-and-titles-after-100.md),
[ADR 0047](0047-activity-provenance-and-an-admin-hold-on-rankings.md) and
[ADR 0102](0102-count-late-syncs-for-a-week-before-a-month-is-final.md).

## Context

Profiles are private by default, so most lines of a ranking read "Anonymous runner": eight accounts of eleven. The only
way out was to show the full name Strava or Apple gave. And boards start again on the 1st without anyone being told.

## Decision

- **A runner can pick the name others see** (`PATCH /api/mobile/me` with `displayName`), stored in `users.display_name`
  with `name_chosen`. Every ranking, profile and push already reads that column. Strava's name no longer replaces it.
- **Nobody becomes public by default.** The app offers the choice; private stays private until the runner says so.
- **Names are checked** (`parseRunnerName`): 2 to 20 characters, letters needed, no emoji or markup, and a short list of
  insults and impersonations. The app lets anyone report a runner by email; an admin hold (ADR 0047) takes them off
  every board.
- **Two pushes a month**, sent by the season cron's midday run: on the 1st, everyone starts at 0; once the month is
  final, each ranked runner learns their place. Hidden runners get neither. `announcements` holds what went out, claimed
  before sending: a job delivered twice tells runners once.

## Options considered

- **Public by default.** Full rankings at once, but it publishes people who never asked.
- **Names made up by Cityfil.** Nothing to moderate, but club members would not recognise each other.
- **A `nickname` column beside `display_name`.** Every reader would have to prefer it; one flag does the same.

## Consequences

- The name Strava gave is lost once another is picked; the runner can type it back.
- Two runners can share a name.
- A push that fails is not sent again.

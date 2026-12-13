# 49. Cap costly actions per runner in the database

Date: 2026-12-10

## Status

Accepted. Amended by [ADR 0058](0058-enforce-the-measured-usage-caps.md): the three measured caps are enforced.

## Context

A signed-in account could repeat several actions without bound, each of which spends something shared: a run upload
is a Strava write of up to 40,000 points, adding the city at a position queues an Overpass import, looking a position
up calls Nominatim, and street and route reads are heavy PostGIS queries. One hostile account was enough to drain a
third-party quota or load the database for every runner.

The two caps that existed, on manual sync and on admin sign-in, kept their counters in process memory. On serverless
hosting each instance has its own memory, so neither cap held: a caller spread over instances was counted from zero
on each. The review sign-in cap ([ADR 0027](0027-review-access-attempt-limits.md)) was already database-backed, but it counts
before it records, so guesses arriving together all pass the count.

The first rule of the anti-cheat work stands here too: an honest runner must not notice.

## Decision

We will count every capped action in one table, `usage_events` (subject, action, time), through one limiter,
`createUsageLimiter`, whose caps live in `USAGE_LIMITS`.

- **Record, then count.** A use is inserted first and the window counted second, in two statements. Uses arriving
  together each see the others, so no more than the cap gets through. A refused use is deleted, so retrying while
  capped does not push the cap further away.
- **Caps far above what the apps do.** Run uploads 30 a day (the app re-sends every waiting run when it opens),
  cities added 5 a day, manual syncs 5 per 15 minutes, admin sign-ins 5 per 15 minutes per caller.
- **Measure before refusing.** Position lookups (60 an hour), route plans (60 an hour) and street reads (120 an hour)
  are counted and reported but not refused yet: no traffic figures exist to prove these numbers never touch an honest
  runner. They are switched on by setting `enforced` once the logs show nobody near them.
- **Fail open.** If a use cannot be counted, the runner goes through and the failure is reported.
- **429, never 400.** The iOS app keeps a run it is told to retry and drops one it is told is unreadable, so a capped
  upload answers 429 with `Retry-After`.
- Signed-out callers are keyed by `ip:` plus the keyed hash of their address already used for review sign-in: no
  address is stored. Rows older than two days are deleted as new ones come in.

Uploads also refuse runs that end more than a day in the future or last more than two days. The check is this loose
on purpose, because that refusal is a 400 and costs the runner the run.

## Options considered

### Option A — One database table and limiter (chosen)

Holds across serverless instances, needs no new service or environment variable, and one place lists every cap.
Costs three small statements per capped request.

### Option B — Keep per-process counters

No migration and no added latency, but the cap is per instance, which on Vercel means it does not exist for anyone
who sends requests in parallel.

### Option C — Vercel Firewall or an external store (Upstash)

Fast and built for this, but the firewall counts by address rather than by runner, so it cannot express "30 uploads a
day per account", and a key-value store is one more service, secret and bill for a project with ten runners.

## Consequences

### Positive

- One account can no longer spend more than 30 Strava uploads or queue more than 5 city imports a day.
- Manual sync and admin sign-in caps now hold across instances.
- A burst of simultaneous requests cannot pass a cap (covered by an integration test firing four times the cap at
  once).

### Negative

- Every capped request pays three extra statements (insert, count, prune).
- Three caps protect nothing until they are enforced.
- The admin sign-in cap is now per caller rather than global: an attacker with many addresses gets five guesses from
  each. The password hash, not the cap, is what resists that.
- The review sign-in cap still counts before it records; it is left as it is and remains a known gap.

### Neutral

- `/api/mobile/streets` does not check that the city belongs to the runner: covered streets are already filtered by
  runner, uncovered ones are public OpenStreetMap data, and the app reads cities it has not linked yet.

## References

- [ADR 0027](0027-review-access-attempt-limits.md) — the database-backed attempts table this follows
- [ADR 0030](0030-city-import-budget-and-plausible-runs.md) — the import budget per runner
- `src/server/usage/usage-limiter.ts`, `src/server/repositories/usage-repository.ts`

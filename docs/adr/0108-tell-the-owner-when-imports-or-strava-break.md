# 108. Tell the owner when imports or Strava break

Date: 2026-12-30

## Status

Accepted

## Context

No run reached Cityfil by itself before 11 December 2026, and nobody noticed: failures only go to the logs and the admin
console, which has to be opened. One runner probably lost two weeks of runs.

## Decision

- **The pipeline's tick checks three things** and pushes to the owner's own devices (`OWNER_USER_ID`), through the APNs
  sender runners already use:
  - **a first import not ended an hour after linking Strava**, unless the runner refused access;
  - **no run from Strava for 72 hours.** Only runs that arrived within a day of their start count: a manual catch-up
    hides a dead webhook. All runners together never went over 49 hours without a run in the year before, and the
    longest wait since sync works is 39. On November's data the alert goes out on the 28th;
  - **Strava refusing the application**, asked with one read as the runner who ran last.
- **Once a day per kind while it lasts**, between 8:00 and 22:00 in Paris, kept in `announcements`: no new table.

## Options considered

- **An error service (Sentry).** Stack traces and crashes too, but a new processor to declare, a package in the Worker,
  and it would not have seen November: nothing failed, runs simply did not come.
- **An email.** Needs a sending service; the push is already there.
- **A schedule of its own.** All five are used, and it would wake the database (ADR 0077).

## Consequences

- One Strava read per tick, 8 to 48 a day out of 1,000.
- A tick rests up to three hours, so an alert can come that late.
- If the jobs Worker, the database or APNs is down, no alert goes out: only an outside check would tell.
- With few runners, three days off for all of them reads as a fault. The delay is one constant.

## Amendment, 1 January 2027: new runners

The owner's phone is also told when a runner signs up, with Apple or Strava. It is sent at once and at any hour, after
the sign-up is answered, so it can neither slow nor fail it; `announcements` keeps it to one per runner. It names the
way in and never the runner: the admin console has the rest.

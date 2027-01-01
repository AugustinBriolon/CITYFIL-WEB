# 112. Ask before showing results to others

Date: 2027-01-01

## Status

Accepted by the owner. Completes [ADR 0111](0111-keep-anonymous-runners-out-of-rankings.md).

## Context

Going public shows a runner to others, but the app spoke of a name and a photo, not of results worked out from Strava
runs. Strava's terms ask for the runner's "prior express consent" before anyone else sees data related to them.

## Decision

- **Before a profile goes public, the app and the site say what others will see**: name, photo, kilometres, places,
  titles and badges, those from Strava runs included; never runs or routes.
- **The date of the yes is kept** (`users.results_shared_at`), and erased when the runner goes back to anonymous.
- **Runners already public are asked once by the app**: stay public, or become anonymous. Until they answer they stay
  public: an older app cannot ask, and boards would empty without anyone having chosen it.

## Consequences

- A runner made public by an older app, or by an admin, has no date, and is asked by the next app.
- Strava may still refuse: another clause forbids showing a runner's data to others with no mention of consent.

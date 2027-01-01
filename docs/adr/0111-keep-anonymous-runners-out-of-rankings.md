# 111. Keep anonymous runners out of rankings

Date: 2027-01-01

## Status

Accepted by the owner. Replaces "private runners stay anonymous" in
[ADR 0105](0105-count-strava-runs-in-neighbourhood-rankings.md), and the last rule on profile visibility of
[ADR 0033](0033-ranking-opt-out-and-default-board.md).

## Context

A private profile, the default, was still ranked for everyone, as "Anonymous runner" with its kilometres. That is a
hidden name, not anonymity, and nobody had agreed to it.

## Decision

- **An anonymous runner is on nobody's board**: cities, neighbourhoods, runners, past champions, titles, public pages,
  and "you were passed" notifications.
- **They see the place they would hold**: on their own screen they are ranked among those others may see.
- **Rivals still see them, by name**, in the city of the rivalry: one invited the other.
- **Choosing a public profile is what shows a runner to others.** Leaving the rankings stays a separate choice: no
  place at all, not even for oneself.
- Nothing is deleted: the rule applies when a board is read (`hiddenFrom`), so going public brings everything back.

## Consequences

- Boards are shorter: 7 of 13 accounts are anonymous today.
- Two anonymous runners may both read "1st": each is, among those they may see.
- A month frozen while a runner is anonymous records another champion.

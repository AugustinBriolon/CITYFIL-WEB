# 105. Count Strava runs in neighbourhood rankings

Date: 2026-12-28

## Status

Accepted by the owner. Replaces, for rankings, the source rule of
[ADR 0092](0092-split-cities-into-neighbourhoods.md) and [ADR 0101](0101-start-every-board-again-each-month.md).

## Context

A neighbourhood's ranking counted only runs recorded in Cityfil or read from Apple Health, since Strava's API policy
(2.3, 6.2) forbids showing a runner's Strava data to others. Every run of the last 30 days came from Strava: the
rankings were empty, and a runner with 56 % of a neighbourhood read that their runs "don't count here". City rankings
and the runners board have always counted Strava's runs.

## Decision

- **Every run counts in a neighbourhood's ranking**, its Keeper and its past champions, as in a city's.
- **Founder still rests on Cityfil's own runs**: it stands for good, and Strava's runs go when an account leaves Strava.
- **Who is named does not change**: private runners stay anonymous, and one can leave the rankings.
- The query starts from the city's streets, not from every run: 1.0 s instead of 5.1 s over 57 cities.

## Consequences

- One rule everywhere, and rankings with someone in them.
- **The owner takes the risk with Strava's policy**, now on three boards instead of two: Strava can refuse more athletes
  or cut the API access of every account. Moving all boards to own runs stays possible, by the same filter.

# 113. Show nothing worked out from everyone's runs

Date: 2027-01-01

## Status

Accepted by the owner. Replaces the community share and never-run streets of [ADR 0037](0037-public-city-pages.md), and
the most-run cities, most runners and community badge of
[ADR 0040](0040-blog-rankings-badge-and-press-page.md).

## Context

Public city pages showed the share of a city its runners had run together, the streets none of them had run, and how
many they were. Most of those runs come from Strava, whose API Policy (5.4) forbids aggregates of its data, anonymous
ones included, and its capacity form asks for that compliance to be certified.

## Decision

- **Public pages, their image, badge and structured data show the city only**: streets, lengths, places, loops.
- **Named runners stay on a city's board**: they chose to be there ([ADR 0112](0112-ask-before-showing-results-to-others.md)).
- **The rankings page keeps one table**, cities by street length, at the same address.
- `PublicCityRepository` no longer reads a runner or a run, so a page cannot show such a figure by accident.

## Options considered

- **Count only runs from Apple Health or recorded in Cityfil.** Allowed, but nearly every city would read 0 %.
- **Keep the figure from five runners on.** It protects each runner, not the rule: aggregates are named in it.

## Consequences

- Pages lose a figure no competitor had. Searches are about kilometres and loops, which stay.
- Pages cached before the change can show the old figures for up to a day.

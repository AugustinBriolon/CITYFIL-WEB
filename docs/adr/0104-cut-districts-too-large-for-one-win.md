# 104. Cut districts too large for one win

Date: 2026-12-27

## Status

Accepted. Extends [ADR 0094](0094-neighbourhoods-from-official-districts.md).

## Context

Joigny read as one neighbourhood: "Le Paradis" held 37 km² of the town's 47 and 39 km of streets. The name and the
limits are INSEE's. In a small town, one district takes the whole countryside, and ADR 0094 could only cut a group of
several districts. 224 neighbourhoods of 3,514 were over its own limit of 20 km, up to 132 km; nobody had conquered one.

## Decision

- **Any neighbourhood over 20 km is cut along its streets** (`splitLargeZone`): halves of equal street length, across
  the side most of its streets spread along, until each is under the limit. One road through the woods does not decide.
- **Named by where they lie**: "Le Paradis Ouest", "Le Paradis Est". A name that says a side already gets letters:
  "Millau Ouest A".
- **Their outline follows the streets**, 150 m around them, so woods and fields belong to no neighbourhood. Streets
  imported later still join the nearest.
- **Only when a city is first cut**, and once by hand for those already cut (`scripts/split-large-zones.ts`, which saves
  what it replaces). One that a runner conquered is never cut: a conquest does not move.

## Options considered

- **OpenStreetMap's hamlets.** Better names, but points without limits, and few of them.
- **Trim the outline only.** Joigny would look right, and 39 km would still be out of reach.

## Consequences

- A straight line may pass between two streets of one place, as it does for even cuts.
- The first cut of a city with such a district takes about a second more per part.

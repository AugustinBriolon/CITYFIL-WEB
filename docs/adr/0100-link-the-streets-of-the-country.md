# 100. Link the streets of the country

Date: 2026-12-22

## Status

Accepted. Amends [ADR 0042](0042-leave-sidewalks-and-crossings-out-of-imports.md) and
[ADR 0099](0099-loops-that-never-meet-themselves.md).

## Context

A 16.7 km loop in Rives-du-Loir-en-Anjou began and ended with the same two kilometres. The road over the motorway beside
the start would have closed it. OpenStreetMap tags that bridge `highway=road`, "type not known yet", which imports left
out: 42 m missing made the whole lane a dead end. Farm tracks were left out too, 117 km of them around that commune.

ADR 0099 called such a way there and back unavoidable, and its measure set it aside instead of counting it.

## Decision

- **Imports keep `track` and `road` as connectors**, like footpaths: they link streets, and never count for coverage.
  Private ones stay out. Service roads and cycle paths stay out: in towns they double the streets beside them.
- **Cities already imported get theirs added**: `pnpm osm:add-country-connectors` asks Overpass one small question per
  city and adds the ways it lacks. No street that counts is touched, so no runner's figure moves.
- **A start near the city's edge gets the neighbouring streets around it**, as one outside the city did.
- **A way there and back costs three times its length** when loops are compared, and is replaced by another way back when
  there is one.
- **A loop does not go all the way round a roundabout** for the new street on it.

Rives-du-Loir-en-Anjou and its surroundings, 60 random starts, 5 to 15 km. "There and back" is more than 100 m at the
start, measured on the line alone:

| Streets a plan gets                   | There and back |
| ------------------------------------- | -------------- |
| As before                             | 25 of 60       |
| With all neighbouring streets         | 17 of 60       |
| With tracks and untyped roads as well | 9 of 60        |

Seven of those nine start on a street that no loop passes, whatever its length; the two others on a loop of less than
1 km. The starts are not the same from one row to the next.

## Consequences

- A loop may follow a farm track: muddy in winter, and not lit.
- The street cells in the bucket (ADR 0087) are built again with these ways: France goes from 317 to 444 MB, and its
  build runs on four threads to fit in the same memory.
- Overpass refused most questions on the day: the script also reads cells built on this machine (`--cells`), which hold
  every French commune but those along the border.
- A start at the end of a lane still has its way there and back.

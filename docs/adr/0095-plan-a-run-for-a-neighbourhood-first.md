# 95. Plan a run for a neighbourhood first

Date: 2026-12-22

## Status

Accepted. Builds on [ADR 0080](0080-measure-loop-searches-on-paris-and-try-smaller-asks.md) and
[ADR 0094](0094-neighbourhoods-from-official-districts.md).

## Context

A runner who picks a neighbourhood wants a run that advances it. The planner starts there but goes where new streets are
plenty: on 28 trials of 6 to 12 km (La Garenne-Colombes, Colombes, Paris, nothing run yet), 27 of 244 km were new streets
of the neighbourhood asked for.

## Decision

- `GET /api/mobile/cities/plan` takes `zoneId`. `planFocusedOuting` shows the planner only the streets left in that
  neighbourhood; the others count as run, so they are only crossed.
- **Several candidates**: the usual tour, and zigzags, street after street, each walked again without the dead ends the
  one before turned back in (12 at most). A tour is tidy when it can take everything; when it cannot, its wide loops
  leave the place. The one with most new street wins, less what is run twice, 150 m per half-turn and 80 m per junction
  passed again; conquering the neighbourhood (95 %) counts as 3 km of new street.
- **Then the usual planner**: with a kilometre or more left, a second leg starts where the first ends, over the whole
  city, and the two are one route. With nothing left in the neighbourhood, the plan is the ordinary one.
- The answer's `plan.zone` tells the new metres there and whether the run conquers it.

The first version always kept a run that conquered. Same trials: about 163 km of the neighbourhood instead of 27, for the same length. On 42 trials, some half run already,
20 of the 21 neighbourhoods a single run could conquer were; all 80 of a second set, once a near miss tries the other
starting streets. 0 to 6 half-turns on most routes, more when a place full of
dead ends is finished. 0.8 s on average, 2.7 s at most (Paris).

On a map that version read as a tangle: 42 junctions passed again and 6.8 half-turns per route, over 96 trials of 6 to
12 km in La Garenne-Colombes and Colombes (25 junctions for the ordinary planner). With the costs above: 33 and 4.0, for
11 % less of the neighbourhood (260 km instead of 293) and the same time to plan. 47 of the 96 conquer instead of 82: a
neighbourhood with less than 2 km left is still finished in one go (21 of 24), a bigger one takes another run.

## Options considered

### Option A — Hide the other streets, then a second leg (chosen)

- Pros: the planner's core and its finish estimate are untouched; the order asked for is guaranteed.
- Cons: a loop may pass by its start halfway.

### Option B — Weigh the neighbourhood's streets inside the planner

- Pros: one leg.
- Cons: every search and its measured efforts (ADR 0080) to tune again, and no guarantee of what comes first.

## Consequences

- Finishing a place full of dead ends still means turning back in them.

# 99. Loops that never meet themselves

Date: 2026-12-22

## Status

Accepted. Supersedes [ADR 0097](0097-grow-a-loop-block-by-block.md). Amended by
[ADR 0100](0100-link-the-streets-of-the-country.md).

## Context

ADR 0097 made passing a crossing again expensive. It still happened, above all in the country, where a loop inside a loop
is the easiest way to the length asked. For a runner a loop is a line that never crosses itself: a rule, not a price.

ADR 0097 also counted crossings by their exact point, which missed most of what a runner sees. This one is judged on the
line alone: a loop meets itself where it comes back within 14 m of itself, more than 90 m further along the run.

## Decision

`simple-loop.ts` only makes loops that never meet themselves.

- **Start from a ring**: two ways with no crossing in common, from the start to a far crossing (Suurballe's algorithm, or
  the cheapest way back that keeps clear of the way out).
- **Then grow it**: part of the ring is swapped for a way round that brings new street, or length while it is short. A
  swap that would touch the ring anywhere is refused.
- **What counts as the same place**: crossings joined by less than 25 m, as a roundabout's; the two sides of an avenue;
  streets within 15 m of each other; a bridge over the way out.
- **At the end of a lane**, the way to the nearest ring is run there and back. Nothing else is.
- More turns cost: a run is not a maze.
- A neighbourhood asked for makes its streets worth twice the others. The rule is the same.

Random starts, 5 to 15 km, loops that meet themselves before and after:

|                                                | Before    | After     |
| ---------------------------------------------- | --------- | --------- |
| Rives-du-Loir-en-Anjou                         | 60 of 100 | 1 of 100  |
| La Garenne-Colombes, Colombes, Issy, Levallois | 97 of 117 | 24 of 117 |
| Paris                                          | 7 of 10   | 0 of 10   |

New street is within 5 % of what it was, or above. The 24 are runs that finish the city.

## Consequences

- **A run that finishes the city still passes places twice**: the app says it finishes the city, and the last streets are
  often dead ends.
- Where no ring is near the length asked, the loop is shorter. Where there is none at all, or it would leave out 500 m of
  new street, the older planners answer.
- A neighbourhood takes two or three runs: a ring passes each crossing once, so about half the streets of a grid.
- Paris takes 1.4 s to plan instead of 0.9 (up to 2.8 for 15 km), measured on a laptop.
- In small towns a longer ask can get slightly less: 2 of 189 made-up towns, 100 to 200 m of new street.
- One-way runs are planned as before.

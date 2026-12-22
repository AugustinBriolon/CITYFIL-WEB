# 97. Grow a loop block by block

Date: 2026-12-22

## Status

Superseded by [ADR 0099](0099-loops-that-never-meet-themselves.md). Replaced the loops of [ADR 0095](0095-plan-a-run-for-a-neighbourhood-first.md); keeps those of
[ADR 0018](0018-round-trip-loops-drawn-before-they-are-filled.md) and
[ADR 0019](0019-collection-loops-for-nearly-finished-cities.md) as fallbacks.

## Context

Loops kept passing through the same places. For a neighbourhood, a zigzag took its streets, then a second loop was
joined at the start: 1 km of 8 was run twice. Without one, a tour of what is left or a street walk did the same.

## Decision

A loop starts small and clean, then grows. Part of it is swapped for another way between the same two crossings, round a
block or a few, wherever that brings new street (`grow-loop.ts`).

- **A street is never run twice**: a way round may only use streets the loop does not, other carriageways included.
- Passing a crossing again costs 80 m of new street, 40 inside the neighbourhood asked for.
- No turning back, nor crossing a wide street to come back down its other side.
- **Neighbourhood first**: nothing else is worth anything until it has no more to give; the loop then grows around it.
- With under a quarter of the run left to conquer it, the tour that finishes the neighbourhood is taken when it is tidy.

Twenty trials of 6 to 12 km in La Garenne-Colombes and Colombes, before and after:

|                         | No neighbourhood | Neighbourhood |
| ----------------------- | ---------------- | ------------- |
| Metres run twice        | 612 → 0          | 980 → 28      |
| Crossings passed again  | 33 → 1.3         | 36 → 2.9      |
| Turns back              | 8.4 → 0          | 5.7 → 0.6     |
| New street, all trials  | 154 → 193 km     | 137 → 154 km  |
| New street in the place |                  | 55 → 35 km    |

Six trials in Paris take as long to plan as before without a neighbourhood (0.9 s), and half as long with one (0.7 s).

## Consequences

- A neighbourhood takes another run or two to conquer: in a grid, every street cannot be run without repeating some.
- A longer outing can still, rarely, conquer a little less than a shorter one: each ask grows small loops of its own.
- One-way runs are planned as before.

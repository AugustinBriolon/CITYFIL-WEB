# 80. Measure loop searches on Paris, and try smaller asks for a loop that falls short

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0079](0079-spend-a-tenth-of-the-search-on-a-loop.md).

## Context

ADR 0079 divided both loop search budgets by ten on the evidence of three towns of 50 to 150 km of streets. Measured
on Paris (78,413 street pieces, 1,529 km, imported locally with `pnpm osm:import-city 7444`), the same change cost
15 % of new streets and made loops shorter than asked: the public Paris page's 10 and 15 km loops came out at 10.0
and 13.6 km instead of 10.4 and 14.8 km, and a 10 km loop on Colombes at 8.4 km instead of 9.9 km. All of the loss
came from the round-trip budget; the tour budget cost nothing at a tenth.

Separately, the property suite (ADR 0078) found that a longer ask could get an outing both shorter and conquering
less than a shorter ask: 24 pairs in 1,192 random loop cities. Each ask searches its own length window, and when no
loop of the length asked exists it falls back on something short.

## Decision

- The round-trip budget goes back to 1 million visits; the tour budget stays at 250,000.
- A loop well short of the length asked (under 70 %) that does not finish the city also plans up to three smaller
  asks, each three quarters of the last, with a quarter of the search budget each, and keeps whichever conquers most.
  The finish estimate's longest walk is left alone: it asks what finishes, not what conquers most.
- Every planner change is measured on Paris as well as the pilot towns, on CPU time rather than wall time (the
  development machine runs other work).

## Results

CPU time per plan; "length" is the planned length over the length asked, for outings that do not finish the city.

| Planner              | Paris new streets | Paris length | Paris mean / slowest | Towns new streets | Towns mean / slowest |
| -------------------- | ----------------- | ------------ | -------------------- | ----------------- | -------------------- |
| before ADR 0079      | 419 km            | 0.999        | 1,107 / 4,838 ms     | 4,310 km          | 231 / 2,440 ms       |
| ADR 0079 (both ÷ 10) | 357 km            | 0.972        | 380 / 1,128 ms       | 4,267 km          | 83 / 509 ms          |
| this ADR             | 419 km            | 0.999        | 626 / 3,690 ms       | 4,333 km          | 123 / 996 ms         |

On 2,400 random cities, answers both shorter and conquering less go from 24 to 0, and no city finish is lost. A
longer ask that runs further but conquers less still happens (17 pairs): it trades new streets for the length asked,
and stays pinned in the property suite.

## Options considered

- **Keep both budgets at a tenth**: fastest, but Paris loses 15 % of new streets and its loops fall short.
- **Round trips at a third**: Paris loses 6 % (392 km) for a slowest plan of 1.4 s.
- **Smaller asks without a cap**: no dominated answer at all, but the slowest Paris plan took about 8 s.

## Consequences

- Plans are 1.8 to 2.9 times faster than before ADR 0079 with no loss of quality, but not as fast as ADR 0079 claimed:
  the slowest Paris plan takes 3.7 s of CPU.
- Pilot towns gave too narrow a view: Paris is now part of every planner measurement.

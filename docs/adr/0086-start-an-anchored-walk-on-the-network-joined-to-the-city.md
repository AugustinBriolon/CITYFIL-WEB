# 86. Start an anchored walk on the part of the network joined to the city

Date: 2026-12-19

## Status

Accepted.

## Context

A loop planned from the runner's position starts on the nearest street joined to the rest of the city
(`nearestConnectedNode`). A one-way walk, and the out-and-back walk a loop falls back on, started on the nearest
street of all. In Paris that can be a stranded piece: from Place Marcel Cerdan (a 32 m square joined to no street),
every one-way run from 5 to 21 km came out at 41 m.

Measured on 192 plans (Paris and the three pilot towns, 5 / 10 / 15 / 21 km, loop and one-way, no start and two
starts on the city's streets, a newcomer and a runner who has run everything within 1.2 km of home), 10 plans that did
not finish the city came out under half the length asked.

## Decision

An anchored walk starts on the nearest street while the streets reachable from it hold at least the length asked
still to run. Otherwise it starts, as a loop does, on the nearest street joined to most of the city. The walk costs
from the start are computed once and reused to pick the first street.

## Results

| Measure (192 plans)                           | Before         | After          |
| --------------------------------------------- | -------------- | -------------- |
| Plans under half the length asked             | 10             | 0              |
| New streets in all plans                      | 1,844 km       | 1,960 km       |
| Plans unchanged, byte for byte                | —              | 172            |
| CPU of the 172 unchanged plans (Paris, towns) | 18.6 s, 11.7 s | 19.4 s, 11.7 s |

- Paris one-way from Place Marcel Cerdan: 41 m → 5.1 / 10.0 / 15.0 / 21.0 km, 4.9 to 18.5 km of new streets.
- Levallois loops of 15 and 21 km from one start: 9.0 km → 15.4 and 21.0 km.
- Levallois one-way from the same start conquers 5 to 12 % less, because the old walk began 1,945 m away from the
  runner. It now starts 17 m away.

## Consequences

- A runner on a stranded square, a footbridge or a pedestrian island gets a full run from the streets around it.
- One more walk over the near graph when the nearest street is stranded; none otherwise. The CPU difference on
  unchanged plans is within the development machine's noise (ADR 0080).

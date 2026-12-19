# 85. Ask Overpass a dozen times per city, and pair twins through a grid

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0024](0024-tiled-street-import.md) on how a city's cells are asked of Overpass,
[ADR 0033](0033-two-concurrent-city-imports.md) on how the two query slots of an instance are shared, and
[ADR 0081](0081-ask-overpass-only-for-the-city-and-pair-twins-without-a-nested-loop.md) on how twins are paired.
Amended by [ADR 0087](0087-read-a-citys-streets-from-cells-built-ahead-in-the-bucket.md): a city's streets are read
from cells built ahead where there are some.

## Context

ADR 0084 pre-imported France's larger communes so a new runner would not wait for Overpass. The goal here is the
other way round: any city in the world imported in under a minute, so that nothing needs importing ahead.

Measured on the production code, the local database and the public French Overpass instance, the heaviest communes
(OSM `admin_level` 8) took:

| City              | Streets   | Cells | Time               |
| ----------------- | --------- | ----- | ------------------ |
| Paris             | 2,473 km  | 4     | 16 s               |
| Madrid            | 7,372 km  | 15    | 31 s               |
| Rome              | 8,012 km  | 30    | 50 s               |
| São Paulo         | 17,289 km | 32    | 59 s               |
| Los Angeles       | 12,219 km | 29    | 73 s               |
| Houston           | 13,270 km | 49    | 91 s               |
| Altamira (Brazil) | 4,896 km  | 1,464 | 25 min (projected) |

Three things set those times:

- **One request per cell.** A vast commune of empty forest is 1,464 cells: 1,464 requests of about a second each.
- **Pairing twins.** Every piece of a street was paired with every piece of the same name before the distance was
  looked at. Houston's avenues run in thousands of pieces: 44 million pairs tried to keep 65,000, 57 s.
- **Storing the cells**, one after another: a dense cell is cut into 40,000 pieces of 50 m in about 2 s.

The public instances are far from equal. On one Houston cell of 8.7 MB, the French instance answered in 4 s,
overpass-api.de in 39 s, and private.coffee with an error page sent as a success.

## Decision

- **A city is asked in a dozen answers at most.** Its cells are grouped into squares of `side` cells, the smallest
  side that makes no more than twelve squares, and each square is asked for the part of it the city reaches into. A
  city no larger than a cell is still asked once (ADR 0081). Cells stay what is stored and what resumes an import.
- **Each answer is handed to the cells it crosses**: a cell receives the streets whose extent reaches its box. A
  cell clips what it is given to itself and the city, so it stores exactly what it stored before.
- **Two answers are awaited at once, on one instance.** The client lets a process hold two requests per instance
  (their rule), shared by every import of the process; a request waits for its instance's slot rather than going to
  a slower one, and goes to the next instance only when its own refuses.
- **Two cells are stored at once**; the rest of the pool's five connections stays with the site.
- **Every call stores at least one answer**, even with no time left: an import always moves on.
- **Twins are paired through a grid**: pieces of the same name meet only within neighbouring cells of 0.0011°, then
  only when their middles are no further apart than the twin test allows (`maxApartMeters` across, the city's
  longest half-piece along), measured flat with a tenth to spare. Both sieves only drop pairs the test refuses.
  Compiling the statement (JIT) cost more than running it for a town, so it is turned off for it.

## Results

The stored streets are the same, to the byte (one MD5 hash over every piece's way, name, kind and geometry), and so
are the twins: on Houston against the former code on the same instance, and the twin pairs on Paris, Colombes, La
Garenne-Colombes and Levallois-Perret (none differs).

| Twin pairing | Before | After  |
| ------------ | ------ | ------ |
| Houston      | 57 s   | 4.3 s  |
| Paris        | 2.1 s  | 1.15 s |
| Colombes     | 0.25 s | 0.07 s |

## Options considered

- **Asking the three public instances side by side**: slower. The two others took ten times as long or failed, and
  every city got slower (Houston 153 s).
- **Larger cells**: a street is cut at the edge of its cell, so the stored pieces would change.
- **Another source than Overpass** (vector tiles, extracts): other geometries, and nothing free that answers a city
  in seconds.

## Consequences

- A city takes about as many Overpass requests as before when small, and far fewer when vast: 18 instead of 1,464
  for Altamira.
- Under a minute holds only while the instance answers at its usual pace. When it is saturated or refuses this
  address, as happened during these measures, an import waits or fails like before, and is retried by the queue.
- A large city's runs are matched once, after its last cell, as a small city's already were.
- A square is a heavier question than a cell. When Overpass cannot answer one (out of time or memory, or every
  instance refusing it), the square is cut in two across its longer side and each half asked again, down to a single
  cell; only a cell that still gets no answer fails the import. The second half waits for the next call when the
  invocation is out of time, the first is always asked.

# 71. Plan from streets kept in columns

Date: 2026-12-15

## Status

Accepted

## Context

Planning a loop loads the whole city. [ADR 0070](0070-run-the-application-as-a-container-on-cloudflare.md) measured
308 MB of heap for a 15 km loop in Helsinki, and chose the host for it: memory is what a plan costs, on any host, and
it grows with the city.

Where it went, on a city of 144,137 streets (the streets of Colombes, La Garenne-Colombes and Levallois-Perret
repeated on a grid and joined, as large as Helsinki):

- the street file was unfolded whole: 23 MB of text, then every street as an object, then a validated copy of each;
- every point of every street was an array of its own;
- the graph held two objects per street, one per direction, each with its own list of points, and a growing list per
  junction;
- finding copies, twins and junctions built strings and lists for every street of the city.

## Decision

We will keep what exists once per street, point or junction in columns (typed arrays), and make objects only for what
a search looks at.

- `decodeCityStreets` reads a file one street at a time. The format does not change: files already stored stay valid.
- `PlanStreet` is a street whose points are a range of one `PointColumn` shared by the city. Its `coordinates` are
  drawn on demand.
- `StreetGraph` is columns. An edge is an index, made an object when looked at, so edges are compared by `index`.
- `NumberTable` replaces `Map` where a key per point or junction is needed.

The algorithm does not change: the same request must give the same route, to the last digit.

## Options considered

### Option A — Columns under the same algorithm (chosen)

Pros: proven by comparing routes with the previous version; helps every host and every city. Cons: typed arrays are
less pleasant to read than lists of objects.

### Option B — Load only the streets near the start

Pros: memory stops growing with the city for short runs. Cons: a long run, a run without a start and a nearly finished
city still need all of it, so the peak stays. It can be added on top later.

### Option C — A binary street file

Pros: nothing to parse. Cons: every stored file has to be written again, read from the database once more each; the
file was no longer the peak once read street by street.

## Consequences

### Positive

Measured on the city above, from the file to the route:

| Plan          | Smallest heap that finishes, before | After | Heap and buffers held at the peak, after |
| ------------- | ----------------------------------- | ----- | ---------------------------------------- |
| 5 km loop     | 293 MB                              | 56 MB | 79 MB                                    |
| 10 km one-way | 461 MB                              | 72 MB | 107 MB                                   |
| 15 km loop    | 359 MB                              | 61 MB | 91 MB                                    |

- 800 plans compared with the previous version (three cities, four states of progress, with and without a start, loops
  and one-way runs, three lengths, finish estimates): all identical.
- Plans are not slower.

### Negative

- Two looks at one edge are two objects: comparing edges with `===` is a bug.
- A plan alone still takes most of a Worker's 128 MB on a city this large, before Next.js itself: this does not by
  itself make ADR 0070's option A possible.

### Neutral

- Not measured on Helsinki itself this time, nor in production.

## References

- [ADR 0068](0068-keep-city-streets-in-files-outside-the-database.md),
  [ADR 0070](0070-run-the-application-as-a-container-on-cloudflare.md)
- `src/lib/coverage/plan-street.ts`, `src/lib/coverage/number-table.ts`, `src/server/streets/plan-streets.ts`

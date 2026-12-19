# 87. Read a city's streets from cells built ahead in the bucket

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0085](0085-ask-overpass-a-dozen-times-per-city-and-pair-twins-through-a-grid.md): Overpass is
asked for a city's streets only where no cell was built.

## Context

Every city import asked public Overpass instances for its streets. On 2026-12-19 the instance the import relies on
answered a Paris square in 32 to 43 s, against 4 to 16 s the day before; the others answered 502 or an error page.
Madrid, Rome, São Paulo and Houston could not be imported within 300 s. No change to the questions fixes a saturated
public server, and a private Overpass server costs €10–40 a month.

The streets of a cell change rarely, and are the same for every runner: they can be prepared ahead.

## Decision

- `pnpm osm:build-street-cells <region.osm.pbf> <region.poly> <out-dir>` reads an OpenStreetMap extract with the
  DuckDB CLI and its `spatial` extension, keeps the ways the Overpass street question keeps (same highway types, same
  `area`, `access` and `footway` exclusions, built from the same constants), and writes one object per 0.1° cell of the
  import grid: `osm-cells/<x>/<y>.json.gz`. A cell holds every way whose bounds reach into it, whole, as Overpass
  answers them; positions are stored as integer steps at OSM's 7th decimal, which reads 4.5 times faster than
  decimals and gives the same numbers back.
- Only cells wholly inside the extract's outline are built: an extract misses the ways that only cross the outside
  part of a border cell. A cell inside with no street is built empty, so that it is not mistaken for a missing one.
- The objects go in the `cityfil` bucket the Workers already bind as `CITY_STREETS` (ADR 0069). The import's street
  source reads the cells covering a box, 16 at a time, each way once; a box with any cell missing, or a bucket that
  fails, is asked of Overpass as before. Nothing else changes: blocks, storage and twins are those of ADR 0085.

## Results

Île-de-France extract (342 MB): 110 cells, 19.5 MB, built in 13 s on a laptop.

| Measure                    | Overpass (2026-12-19)    | Cells (local disk)           |
| -------------------------- | ------------------------ | ---------------------------- |
| Streets of one Paris cell  | 4.1 s (best day) to 43 s | 44–62 ms                     |
| Streets of Paris (4 cells) | 32–43 s per answer       | 142–242 ms                   |
| Paris import, end to end   | 36.1 s and 53.7 s        | 8.4–13.6 s                   |
| Ways stored for Paris      | 44,159                   | 44,159, 44,157 bit-identical |

The two ways that differ were edited in OpenStreetMap between the extract and the Overpass answer (one lost a node).
What is left of an import is storing it in PostGIS (about 9 s for Paris), no longer the question.

## Options considered

- **A private Overpass server**: answers in seconds, not milliseconds, and costs €10–40 a month.
- **Overture Maps through DuckDB**: free, but its roads are split at every junction and classed differently from OSM
  highways, so the stored streets would change; each query also takes seconds.
- **Public vector tiles**: simplified geometries, no way ids.

## Consequences

- Cells are as fresh as their extract: an edit made after it shows at the next build. Rebuilding a region is a
  rerun of the script and a copy to the bucket.
- The planet extract is 96 GB, more than this laptop can hold at once: the world is built region by region from
  Geofabrik extracts, each deleted after its cells are written. R2 storage beyond the free 10 GB costs about
  $0.015 per GB a month; the world is estimated at a few GB.
- A cell read from R2 is a network round trip, not a disk read: tens of milliseconds more per batch of 16, not yet
  measured from a Worker.
- The boundary of a city is still asked of Overpass: a small question (68 kB), but an import still needs Overpass to
  answer it.

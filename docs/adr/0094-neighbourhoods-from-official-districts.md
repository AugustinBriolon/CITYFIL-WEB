# 94. Neighbourhoods from official districts

Date: 2026-12-22

## Status

Accepted. Replaces how [ADR 0092](0092-split-cities-into-neighbourhoods.md) cuts and names neighbourhoods, and dates a
conquest. Its size for a city in one piece, titles, territory and streak stand.

## Context

On the first day, La Garenne-Colombes was cut into "Boulevard National", "Avenue du Général Leclerc" and "Boulevard de
la République": places nobody calls neighbourhoods. The same day, a runner with years of runs read "0 of 3" over two
neighbourhoods at 100 %, because conquests were only recorded after a new run, and got a full-screen congratulation for
streets run long ago.

## Decision

- **Cut along INSEE's districts** (IRIS, drawn by IGN, Licence Ouverte 2.0): 16,409 of them, in every French commune of
  about 5,000 to 10,000 inhabitants or more. `scripts/import-districts.ts` stores them once in `districts` (16 MB), to
  run again when INSEE redraws them. Cities already cut do not move.
- **Grouped for the game** (`lib/conquest/districts.ts`): "Roquette 1" to "Roquette 21" are Roquette; under 2.5 km of
  streets, a district joins the neighbour it shares most border with; over 20 km, a group is cut in two halves, North
  and South or East and West. La Garenne-Colombes gets 8, Colombes 23, Paris 118.
- **Elsewhere**, a city over 15 km keeps ADR 0092's even groups, named by where they lie: "Lamballe Nord".
- **A conquest is dated by the run that did it**, not by when Cityfil learnt of it, and is recorded as soon as the
  runner opens the city. A title's date (`own_conquered_at`) stays the day Cityfil held the runs.
- **Only news is told**: the full-screen page and the notification are for a conquest by a run of the last three days.

- **Nobody waits for them.** Runners' cities are cut ahead: as their import ends, and up to 100 per pipeline tick for
  those already stored. `GET /api/mobile/me/zones` answers all of a runner's cities at once, cutting for 25 s at
  most those not cut yet; the app keeps the answer on
  disk, reads it at launch and asks again once per launch and after a run that covered something. A city's page then has
  its neighbourhoods on its first frame, without a network even (1.8 s before, on a local server).

## Options considered

### Option A — INSEE's districts, grouped (chosen)

- Pros: names and limits residents know, official, one import, no service asked while a runner waits.
- Cons: France only; a few names are a planner's ("Zone Industrielle").

### Option B — Ask IGN when a city is first opened

- Pros: nothing to store.
- Cons: answers took 2 to 41 s when measured, and a cut is for good.

### Option C — OpenStreetMap neighbourhoods

- Pros: every country.
- Cons: mostly points without limits, and uneven: 119 in Rennes, none in many towns.

## Consequences

- The app credits INSEE and IGN beside OpenStreetMap.
- Migration 0038 drops the first day's neighbourhoods; each city is cut again when next opened, and conquests are worked out again from the runs.

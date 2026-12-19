# 33. Ranking opt-out and the default board

Date: 2026-12-02

## Status

Accepted. Amended by [ADR 0081](0081-ask-overpass-only-for-the-city-and-pair-twins-without-a-nested-loop.md): a cell
asks only for the part of it inside the city, and one import holds two requests at most.

## Context

Privacy had one switch, `users.profile_visibility` ("private" | "public"). A private runner is still ranked: the
city ranking, the share card and the "X passed you" push all count them, they just appear without a name. Some
runners do not want to be in any ranking at all, only to see their own streets. Separately, runners with an
invited crew asked to open a city on their crew's ranking rather than on everyone's.

## Decision

- **Two new columns on `users`** (migration `0014_ranking_preferences`): `appear_in_rankings boolean default true`
  and `ranking_scope text default 'everyone'`. The defaults are today's behavior, so no existing runner changes.
- **Opted out means absent, not anonymous.** A runner with `appear_in_rankings = false`:
  - is left out of every city ranking (full and rivals-only), every other runner's rank and total, and the
    Conquest list's ranks; their own ranking request lists the others with `you: null`;
  - holds no title: Founder, Conqueror and Keeper are picked among the runners still in rankings, so the next
    runner in line holds the title meanwhile;
  - has no share card (`previewScore` returns nothing), so old score links stop naming a rank;
  - neither triggers nor receives "you were passed" pushes. The "your run conquered X" push to the runner
    themselves still goes out: it is about their own streets.
- **Nothing is deleted.** Conquests, season metres and coverage are still recorded while opted out; the filter is
  applied when rankings and titles are read. Opting back in restores the runner's ranks and titles exactly.
- **Filtering in services, not SQL.** `UserRepository.listHiddenFromRankingIds()` returns the (small) set of
  opted-out runners; services drop their rows with `withoutHidden`. The ranking SQL stays unchanged and the rule
  is unit-tested against in-memory fakes.
- **The default board maps onto rivalries.** `ranking_scope = 'rivals'` ranks the viewer with their rivals on that
  city (the existing per-city invite clique). The ranking route takes `scope=everyone|rivals` (default
  `everyone`, so older apps are unchanged); the app passes the runner's preference and lets them switch.
- **Profile visibility is unchanged** and orthogonal: it decides whether a ranked runner is named.
- The crew board (`/cities/:id/board`) still lists an opted-out rival's coverage to the rivals they chose: it is
  an invited group, not a ranking.

## Consequences

- `CityRanking.you` is nullable. An older app fails to decode the ranking only for a runner who opted out, which
  needs the new app.
- Each ranking read costs one more small query (opted-out ids). Revisit with a SQL filter if that set grows large.
- The migration must reach production before the new app ships, like `0012_push_devices`.

## References

- `src/lib/conquest/visibility.ts`, `src/server/services/conquest-service.ts`,
  `src/server/services/run-notify-service.ts`, `src/app/api/mobile/me/route.ts`,
  `src/app/api/mobile/cities/[areaId]/ranking/route.ts`

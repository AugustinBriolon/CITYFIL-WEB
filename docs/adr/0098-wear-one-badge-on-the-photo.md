# 98. Wear one badge on the photo

Date: 2026-12-22

## Status

Accepted. Extends [ADR 0044](0044-global-ranking-on-unique-street-km-runner-profiles-and-badges.md).

## Context

Badges are only seen by opening a runner's profile. The iOS app lets a runner put one on their photo (iOS ADR 0011), and
others must see it where they compare themselves: the runners board, a city's ranking, the profile.

## Decision

- `runner_badges` gains `worn`, false by default, with a partial unique index: one worn badge per runner.
- `PATCH /api/mobile/me` takes `wornBadgeId`: a badge id, or null to take it off. A badge that is not held answers 409
  and nothing else sent with it is saved.
- Lines of both boards carry `wornBadge`, the whole badge, so the app draws it without another request. The profile
  carries `wornBadgeId`, one of its `badges`.
- A line without a name has no worn badge: a Conquest badge names a city, which could trace a private runner back.

## Options considered

### Option A: a flag on `runner_badges` (chosen)

- Pros: a badge that is not held cannot be worn; a deleted badge or account takes its flag along.
- Cons: changing badge writes two rows, in a transaction that locks the runner's badges.

### Option B: `users.worn_badge_id`

- Pros: one column, already read with the user.
- Cons: nothing ties it to a badge that is held; each reader has to check it again.

### Option C: chosen automatically, the rarest badge

- Pros: no storage.
- Cons: no choice, which is the point of the feature.

## Consequences

### Positive

- Additive: older apps ignore the new fields, and the running backend ignores the new column.

### Negative

- A board makes one more query, plus one per worn Conquest badge for its city: 51 at most on a full board.

### Neutral

- The migration must be applied before the code is deployed: `listBadges` reads every column.

## References

- `drizzle/0039_worn_badge.sql`, `src/server/conquest/profile-badge.ts`

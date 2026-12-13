# 61. Count App Store button taps in daily counters

Date: 2026-12-13

## Status

Accepted

## Context

The website's job is to send visitors to the App Store, and nothing measures whether it does. Vercel Web Analytics
is not enabled on the project and the owner chose to leave it off. App Store Connect reports what happens on the
store page, not which page of the website a visitor came from, nor how many tapped the button at all.

The one table that records events, `usage_events` ([ADR 0049](0049-cap-costly-actions-per-runner-in-the-database.md)),
is a rate limiter: every write deletes rows older than two days. A tap stored there would be gone before anyone read
it.

The button appears on eight kinds of page (landing, sign-in, city, route, route generator, guide, blog, compare),
in French and in English. The question to answer is "how many taps a day, from which kind of page".

## Decision

We will count taps in a new table, `store_taps`, with one row per UTC day, page and language, and a `taps` counter.

`AppStoreButton` takes a required `source` prop naming its page. On click it sends
`{ source, locale }` to `POST /api/store-tap` with `navigator.sendBeacon`, which outlives the page being left, then
follows the link as before. The route:

- accepts only a `source` and a `locale` from closed lists (`src/lib/store-tap.ts`), in a body of at most 200
  characters, so the open endpoint cannot be made to store free text;
- is capped at 20 taps an hour per caller with the existing usage limiter, keyed on the same keyed hash of the
  address as the admin sign-in cap;
- adds one to the day's counter with an upsert;
- always answers 204, whatever happened.

## Options considered

### Option A — A table of daily counters (chosen)

Answers the question exactly, from the first tap. At most 16 rows a day. Stores nothing about the visitor. Costs one
additive migration, one route and one prop on the button.

### Option B — Apple campaign links (`ct` token per page)

No table and no route: App Store Connect would report store page views and downloads per page. It does not count
taps, and Apple is believed to hide campaigns under a minimum number of downloads, which at the current volume
would hide everything. That threshold was not verified. It can be added later on top of option A.

### Option C — Vercel Web Analytics custom events

No code beyond one call. Declined by the owner, and it would send visitor data to a third party.

### Option D — A redirect route (`/go/app-store`)

Works without JavaScript. But every crawler that follows the link would be counted as a tap, and the link on the
page would no longer point at the App Store.

## Consequences

### Positive

- "Taps a day per page and language" is one query on `store_taps`, starting the day this ships.
- No personal data: no address, no cookie, no identifier is stored with a tap. The caller's hashed address lives
  only in `usage_events`, for two days, like every other capped action.
- Crawlers do not inflate the count, since they do not run the click handler.

### Negative

- A visitor without JavaScript, or whose browser blocks beacons, is not counted. The number is a floor.
- Anyone can add up to 20 taps an hour per address by calling the route. The counter is an indication, not an
  audit.
- `AppStoreButton` becomes a client component, and every page that shows it must name itself with `source`.

### Neutral

- A tap is not a download. Downloads are read from App Store Connect.
- Days are UTC, so a tap just after midnight in Paris counts on the previous day.

## References

- [ADR 0049](0049-cap-costly-actions-per-runner-in-the-database.md),
  [ADR 0058](0058-enforce-the-measured-usage-caps.md)
- `src/lib/store-tap.ts`, `src/app/api/store-tap/route.ts`, `src/server/repositories/store-tap-repository.ts`,
  `drizzle/0028_store_taps.sql`

# 37. Public city pages

Date: 2026-12-09

## Status

Accepted. The community share and never-run streets are replaced by
[ADR 0113](0113-show-nothing-worked-out-from-everyones-runs.md).

## Context

People search "courir à {ville}", "parcours running {ville}" and "combien de km de rues à {ville}". The site had eight
indexable pages and none per city, although the database already holds what no competitor has: every city's streets
from OpenStreetMap, its runners, its rankings and titles (`docs/marketing/seo-geo-brief.md`, phase 1). Pages
generated in bulk without real content are ignored or penalised by search engines, and runners' routes must stay
private.

## Decision

- **One French page per imported city at `/fr/courir/{slug}`**, plus a hub (`/fr/courir`) and one page per
  département (`/fr/courir/departement/{name-code}`), listed in their own sitemap (`/fr/courir/sitemap.xml`).
- **A city's slug is set once and never changes.** `areas` gains `slug` (unique), `insee_code` and `country_code`
  (migration 0016, additive). The import fills them from the OSM boundary (`ref:INSEE`, country from a boundary
  point); `pnpm areas:backfill-identity` fills cities imported before. A taken name falls back to the département
  (`saint-denis-93`), then the OSM id. A name in another script (a Seoul neighbourhood) has no readable slug and
  gets `ville-{osm id}`.
- **Only pages with something to say are indexed**: at least 20 named streets (`MIN_STREETS_TO_INDEX`) and a name
  in Latin letters, since the pages are in French. Others
  answer with `noindex, follow` and stay out of the sitemap and the hub. A département page is indexed from three
  cities.
- **Privacy**: the page shows the community's share as one figure, never a map of run streets. Streets nobody has run
  are listed only from five runners (`MIN_RUNNERS_FOR_COMMUNITY_DETAIL`); below that, the longest streets are listed
  instead. Rankings and titles name public profiles only and leave out runners who opted out (ADR 0033).
- **Cached, never computed per visit**: pages and the street map are rendered on first visit and refreshed daily
  (ISR, `revalidate = 86400`, `generateStaticParams` returns nothing so the build needs no database); the hub and
  sitemaps render per request from a list cached a day (`unstable_cache`). Queries live in a read-only
  `PublicCityRepository` that never takes a user id.
- **The street map is a separate SVG** (`/fr/courir/{slug}/carte.svg`, Web Mercator, ~4 m simplification), so the
  HTML stays light and no WebGL map loads on these pages.

## Consequences

- Deploy only after migration 0016 is applied: the code reads the new columns.
- A city page can lag a day behind the app.
- Suggested routes per city, English pages and hand-written guides for large cities are later phases.

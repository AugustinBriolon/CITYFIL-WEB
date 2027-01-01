# 116. One sitemap per page family, and the nearest cities kept apart from frozen pages

Date: 2027-01-01

## Status

Accepted. Amends [ADR 0037](0037-public-city-pages.md), [ADR 0041](0041-import-every-commune-above-a-population.md) and
[ADR 0089](0089-archive-the-streets-of-cities-nobody-runs-in.md).

## Context

The sitemaps hold about 9,000 addresses, 6,696 of them loops, in one city sitemap. Search Console reports indexing per
sitemap, so nobody can tell whether Google leaves out cities or loops (`docs/marketing/seo-strategy-2027-01-01.md`).

A city page is meant to link eight neighbours, but a sample of 220 pages linked a median of two or three places. Only
cities sharing a border counted, and an archived city keeps the neighbours it had on the day its page was frozen, before
most others were imported.

## Decision

- **One sitemap per family**: `/fr/courir/sitemap/{villes,departements,parcours-5-km,parcours-10-km,parcours-15-km}.xml`.
  `src/lib/sitemaps.ts` is the one list, used by the sitemap index and by `pnpm indexnow:submit`. The old
  `/fr/courir/sitemap.xml` redirects to the index. The rankings page joins the hub in the main sitemap.
- **Loops carry a `lastmod`**: the date of their city's last import, the only thing that changes them.
- **The eight nearest indexable cities**, bordering or not, the nearest centre first.
- **Read apart from the city's figures** (`loadCityNeighbours`), kept 30 days and never frozen, so archived cities get
  them too without touching their frozen pages or `PUBLIC_CACHE_VERSION`.

## Options considered

- **Freeze the archived pages again**: their streets are gone, so their figures cannot be computed again.
- **Work the nearest cities out from the cached list of all cities**: no query, but every page would parse the whole
  list, and the list holds no position.

## Consequences

- One short query per city a month, on top of those of ADR 0088.
- A newly imported city can take a month to appear on its neighbours' pages.
- New links do not move a city's `lastmod`, which keeps dating its streets.

# 88. Keep public page data in the bucket, past deploys

Date: 2026-12-19

## Status

Accepted. Amends [ADR 0037](0037-public-city-pages.md) and [ADR 0056](0056-keep-crawlers-from-replanning-city-loops.md) on
where the public pages' data is cached.

## Context

Since 2026-11-26 the production database has cost 15,000 to 22,000 compute-unit seconds a day (about $13–20 a month
on Neon's Launch plan), against a few hundred to 5,000 before. It has ten users. At night, with nobody running, it
stayed awake 20 to 37 minutes an hour: ten minutes of the Worker's traffic held only a crawler
(`meta-webindexer`) going through city loop pages in bursts, the first page of each taking 3.7 to 4.5 s.

The public pages cache their data with `unstable_cache`, and their HTML through Next's incremental cache. On
Cloudflare both live in R2 under keys that carry the build id (`incremental-cache/<buildId>/<hash>`), so every deploy
starts with an empty cache, and this week saw 7 to 38 commits a day. After each deploy, every page a crawler asked
for was rendered again, which woke the database (Neon bills five minutes after the last query) and planned the loop
again. The old caches are never deleted: 28,900 objects, 1.2 GB.

## Decision

- The five loaders of `src/server/cities/public-city-pages.ts` (city list, city figures, street map, loops,
  rankings), through which every public page reads the database, keep their values in the `cityfil` bucket
  (`CITY_STREETS`) under `public-pages/v<version>/<loader>/<arguments>.json`, with the time they were stored. A fresh
  value is read without the database; a stale or missing one is computed once and written back. The lifetimes are
  unchanged: a day, a week for loops.
- A null is kept like any value: a crawler asking for a city that does not exist does not wake the database either.
- A bucket that cannot be read or written leaves the value computed, as before. Without a bucket (local runs, tests,
  CI) the loaders keep `unstable_cache`.
- `PUBLIC_CACHE_VERSION` is bumped when a cached value changes shape, since values outlive the code that wrote them.

## Consequences

- A deploy no longer empties the public pages' data: a page rendered again after a deploy reads the bucket, and the
  database wakes at most once a day per city page and once a week per loop, whatever the number of deploys.
- The HTML cache is still emptied by each deploy; rendering a page from the bucket costs the Worker's time only.
- A change to a cached type without a version bump would hand old values to new code: the bump is part of the
  change.
- The values of older versions are left in the bucket; they are small (a few kB per city) and can be deleted by
  prefix.

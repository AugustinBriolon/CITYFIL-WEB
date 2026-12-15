# 72. Run the application in two Durable Objects

Date: 2026-12-15

## Status

Accepted. Supersedes [ADR 0070](0070-run-the-application-as-a-container-on-cloudflare.md). Vercel serves production
until the cut-over.

## Context

[ADR 0070](0070-run-the-application-as-a-container-on-cloudflare.md) chose a container because planning a large city
did not fit in a Worker's 128 MB. Two things changed: the planner holds five times less
([ADR 0071](0071-plan-from-streets-kept-in-columns.md)), and the product owner wants a paid plan only as a last resort.
Containers need one.

A Worker of the free plan has 10 ms of CPU per request. We measured what that means on the account itself, with test
Workers that held no runner's data and were deleted afterwards:

| Where the work ran     | CPU per call      | Refused by Cloudflare |
| ---------------------- | ----------------- | --------------------- |
| Worker, light request  | median under 1 ms | 0 of 100              |
| Worker, medium request | median 18 ms      | 13 of 200             |
| Worker, heavy request  | 0.1 to 0.7 s      | 19 of 60              |
| Queue consumer         | 0.1 to 1.5 s      | at least 7 of 55      |
| **Durable Object**     | 0.6 to 3.3 s      | 0 of 100              |

The real planner then ran in a Durable Object on Paris (181,171 segments) and Lyon (69,406): 102 routes out of 102 as
computed locally, median 4.7 s and 2.0 s, at worst 9.2 s, no memory reset. Five Paris plans started together used 22 s
of CPU in one go.

## Decision

We will run the whole Next.js application, built by the OpenNext adapter, inside Durable Objects of the free plan.

- The Worker `cityfil` receives every request, replaces the headers a visitor can forge, and passes it to one object.
- Requests that may plan a route go to the same application in a second Worker, `cityfil-plans`, one at a time. Objects
  of one Worker can share a thread and 128 MB; two Workers do not.
- Static files are served before any Worker runs.
- Articles, city guides and fonts are attached to the Worker by configuration: it finds them under its working
  directory, so the code that reads them does not change.
- City street files are read through the R2 binding on Cloudflare and over HTTP elsewhere, the same objects.
- Rendered pages and cached values live in an R2 bucket.
- `pnpm cf:build` empties the settings OpenNext copies from the local `.env*` files. Without that, the Worker's code
  carried the developer's secrets.

## Options considered

### Option A — Durable Objects (chosen)

Pros: almost no change to the application; free; the database pool lives on between requests. Cons: one place, one
thread each; rests on a limit Cloudflare documents ambiguously.

### Option B — A small API Worker and pages generated in advance

Pros: each request measured at 1.4 to 6.1 ms of CPU, under the limit; no ambiguity for pages. Cons: every page is
rewritten, and plans still need an object.

### Option C — Plan on the runner's device

Pros: no server computation; routes are the same to the last digits in Safari's engine. Cons: 0.7 to 17 s in the engine
an iOS app embeds, a hidden web view to avoid it, and large downloads.

### Option D — The container of ADR 0070

Pros: no CPU or memory question. Cons: a paid plan, 9 to 18 USD a month.

## Consequences

### Positive

- No hosting cost at today's traffic. The free allowance is 13,000 GB-s a day; an object awake all day uses 11,059.
- Checked locally with both Workers: the end-to-end suite passes (27 of 27); signed-in answers match `next start` on
  Colombes, Lyon and Paris (103 of 104; the last differs in the twelfth digit of a sum made by Postgres).

### Negative

- Cloudflare's pages disagree: 30 s of CPU per request for a Durable Object on one, the Worker's limits on another. We
  rely on what we measured, up to 9 s for a single plan; the 5 USD plan is the fallback if they enforce the lower one.
- A plan takes about three times longer than on the developer's machine, and waits for the one before it.
- The two configuration files repeat their shared settings.

### Neutral

- Not checked on Cloudflare: Next.js itself, Neon, the Strava sign-in, background work.
- The schedules stay empty and the pipeline still uses Vercel Queues on Vercel, until the next step.

## References

- [ADR 0069](0069-store-city-street-files-in-cloudflare-r2.md), `cloudflare/`
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/platform/limits/

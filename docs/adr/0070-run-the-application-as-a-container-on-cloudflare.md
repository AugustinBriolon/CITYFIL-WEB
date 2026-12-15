# 70. Run the application as a container on Cloudflare

Date: 2026-12-15

## Status

Proposed. Would supersede the hosting part of
[ADR 0007](0007-host-on-vercel-with-a-managed-postgres-database.md) once the move is done; the database stays on Neon.

## Context

The product owner wants the product off Vercel, on Cloudflare, step by step. City street files already live in
Cloudflare R2 ([ADR 0069](0069-store-city-street-files-in-cloudflare-r2.md)).

Cloudflare's usual home for a Next.js application is a Worker, through the OpenNext adapter. A Worker has 128 MB of
memory. Planning a loop loads every street of the city, so we measured it before choosing, on production's largest
cities, with Node's heap capped:

| City (segments)     | 5 km loop | 15 km loop | Under a 110 MB heap    |
| ------------------- | --------- | ---------- | ---------------------- |
| Helsinki (142,184)  | 119 MB    | 308 MB     | 15 km loop runs out    |
| Amsterdam (105,427) | 159 MB    | 283 MB     | not run                |
| Antwerpen (49,626)  | 86 MB     | 194 MB     | both loops fit (90 MB) |

CPU is not the limit: at most 2.9 s per loop. Memory is, from about 100,000 segments, before counting what the
framework itself holds, and the product is meant to hold cities larger than Helsinki.

The application also uses what a Worker lacks or handles differently: `proxy.ts` on the Node.js runtime, a TCP
connection to Postgres, files read from disk at render time, work continued after the response for up to 300 s.

## Decision

We will run the application on Cloudflare as one Node.js server in a container, not as a Worker.

- `NEXT_OUTPUT=standalone` makes `next build` emit a self-contained server; the `Dockerfile` builds it into an image.
  Every other build, Vercel's included, is unchanged.
- A small Worker in front routes requests to the container and owns the schedules (Cron Triggers calling the three
  cron routes with `CRON_SECRET`).
- Pipeline hops run in-process in the container, as they already do off Vercel: a long-lived server has no 300 s
  limit to work around. Whether to put Cloudflare Queues in front for retries is left to the cut-over.

Still to do before any traffic moves: build and deploy the image, replace the two `VERCEL` / `VERCEL_ENV` checks
with a host-neutral setting, copy the production variables, check sign-in, the mobile API and the pipeline on a test
address, then move the schedules and the domain, keeping Vercel ready to take the domain back for a week.

## Options considered

### Option A — A Worker through OpenNext

Pros: the documented path, scales to zero, no image to build. Cons: 128 MB does not hold the planner on large
cities (measured above); `proxy.ts`, the Postgres driver and the disk reads all need rework.

### Option B — A Worker for pages, a container for the planner

Pros: cheap pages, memory where it is needed. Cons: two deployments and a network hop inside every plan, plus all of
option A's rework, for an application with ten runners.

### Option C — The whole application in a container (chosen)

Pros: the code runs as it does today; memory is a setting; no adapter between Next.js and the host. Cons: a
container costs while it is awake and starts slower than a Worker; an image to build and keep patched.

### Option D — Make the planner fit in 128 MB

Plan on a clipped part of the city, or store the graph more tightly. Clipping was tried and left plans short; a tighter graph only moves the limit to a larger city.

## Consequences

### Positive

- No code path depends on the host beyond two environment checks.
- The same image runs anywhere a container runs, Cloudflare or not.

### Negative

- The image has not been built yet: Docker was unavailable when this was written. Only the standalone server it
  wraps was run, locally, serving static pages and refusing an unsigned cron call.
- Cold starts of a container are slower than Vercel's functions; the nightly warm-up matters more.

### Neutral

- Vercel Queues and `vercel.json` stay until the cut-over, then go.

## References

- [ADR 0007](0007-host-on-vercel-with-a-managed-postgres-database.md),
  [ADR 0068](0068-keep-city-streets-in-files-outside-the-database.md),
  [ADR 0069](0069-store-city-street-files-in-cloudflare-r2.md)
- `Dockerfile`, `next.config.ts`

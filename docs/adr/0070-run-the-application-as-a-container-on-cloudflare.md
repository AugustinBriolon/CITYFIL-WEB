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

- One container, 1 vCPU and 2 GiB, kept up between two watchdog ticks: its page cache is on a disk that is lost when
  it stops, and pipeline hops go on after the response that started them.
- In a container `request.url` names the server's own address, so every address the application derives from a request
  goes through `visitorUrl()` (`Host` and `X-Forwarded-Proto`). The Worker sets the forwarded headers itself: a
  visitor's own values never reach the rate limits or the sign-in.

Still to do before any traffic moves: deploy, set the production variables, check sign-in, the mobile API and the
pipeline on the test address; then move the schedules and the domain, whose DNS is not on Cloudflare yet, keeping
Vercel ready to take the domain back for a week.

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

- Only the queue and one environment check still depend on the host.
- The same image runs anywhere a container runs, Cloudflare or not.

### Negative

- Checked on a developer's machine only, with `wrangler dev` and the local database: pages, the split between the two
  hosts, web sign-in up to Strava refusing a made-up code, a signed watchdog call, and recovery from a killed container
  in 1.4 s. Not checked: anything on Cloudflare itself, including the replacement of a running container on deploy.
- About 18 USD a month at the published rates (5 for the Workers plan, 13 for 2 GiB and 4 GB of disk all month), CPU
  beyond 375 minutes on top.
- One container is a single point of failure, and a deploy makes requests wait for its restart.
- The page cache is lost on every deploy: pages are planned again until the nightly warm-up.
- Cold starts of a container are slower than Vercel's functions; the nightly warm-up matters more.

### Neutral

- Vercel Queues and `vercel.json` stay until the cut-over, then go.

## References

- [ADR 0007](0007-host-on-vercel-with-a-managed-postgres-database.md),
  [ADR 0068](0068-keep-city-streets-in-files-outside-the-database.md),
  [ADR 0069](0069-store-city-street-files-in-cloudflare-r2.md)
- `Dockerfile`, `next.config.ts`, `cloudflare/`, `src/lib/hosts/visitor-url.ts`
- https://developers.cloudflare.com/containers/pricing/

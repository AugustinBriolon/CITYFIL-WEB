# 73. Run background work from a job queue on Cloudflare

Date: 2026-12-15

## Status

Accepted. Completes [ADR 0072](0072-run-the-application-in-two-durable-objects.md). On Vercel,
[ADR 0054](0054-deliver-pipeline-hops-through-vercel-queues.md) still applies until the cut-over.

## Context

Background work is a chain of hops delivered by Vercel Queues, plus three schedules. Cloudflare has its own queues and
Cron Triggers, but on the free plan:

- a queue consumer is cut off: at least 7 of 55 test jobs of 0.1 to 1.5 s of CPU were killed (ADR 0072);
- a Cron Trigger has 10 ms of CPU;
- one invocation may make 50 outgoing calls. A street import asks Overpass once per grid cell for up to 100 s, and the
  watchdog reads 30 traces from Strava, restarts ten runners' chains and drains the street queue in one go;
- `node:http2`, which push notifications use, is not something a Worker offers.

## Decision

We will keep jobs in Durable Objects and run them from their alarms, in a third Worker, `cityfil-jobs`.

- A job is an address of the application, requested with `CRON_SECRET`. It is written to the object's storage before
  anything runs and deleted once answered, so it runs at least once. One job per alarm: each gets its own limits.
- Jobs of one name run in order, others side by side. A runner has one name per kind of hop, so an import does not
  hold back the matching of what is already there.
- The hop route answers 503 with the wait before the next delivery, by the rule Vercel Queues follows today: five
  deliveries, 30 s to 4 min apart. A job cut off without an answer is tried again after a minute, six times at most.
- A job counts its outgoing calls (`withCallBudget`) and stops at 35: the city goes back in the queue with its cells
  kept, and the chain carries on in another job.
- On Cloudflare the watchdog gives each runner a job of their own, and the nightly warm-up visits each page as a job
  instead of planning sixty cities' loops in one.
- Connections belong to the Durable Object that opened them, so `getServices()` keeps one set of services per object.
- Push notifications go through `fetch` in a Worker.

## Options considered

### Option A — Alarms of Durable Objects (chosen)

Pros: free; each job has the CPU measured for objects; order and retries are ours. Cons: about 70 lines of queue to
keep, where a product would do.

### Option B — Cloudflare Queues

Pros: a managed queue with retries. Cons: consumers were killed in our own test; 10,000 operations a day, three per
message.

### Option C — GitHub Actions on a schedule

Pros: no CPU limit. Cons: a runner's first analysis waits for a machine to start, and production data moves through a
service meant for building software.

## Consequences

### Positive

- Checked locally with the three Workers and a copy of the database: a waiting runner's chain imported a real town from
  OpenStreetMap (1,349 segments); killed midway, the job came back by itself and the import was taken over by the next
  watchdog; Paris was imported whole (78,535 segments) in a minute with the heap capped at 100 MB.

### Negative

- An import cut off midway waits 6 to 10 minutes and the next watchdog, as on Vercel.
- The limit of 50 calls is taken from the documentation; the local runtime does not enforce it.
- Pages are kept per build: each deploy starts with an empty page cache, filled by visits and the nightly warm-up.

### Neutral

- Not checked on Cloudflare: alarms, Strava, and whether Apple accepts pushes sent by a Worker's `fetch`.
- The schedules stay empty until the cut-over: two hosts must not run them at once.

## References

- `cloudflare/jobs.mjs`, `cloudflare/job-box.mjs`, `src/server/jobs/`, `src/app/api/internal/pipeline/hop/route.ts`
- https://developers.cloudflare.com/durable-objects/api/alarms/
- https://developers.cloudflare.com/workers/platform/limits/

# 54. Deliver pipeline hops through Vercel Queues

Date: 2026-12-11

## Status

Superseded by [ADR 0073](0073-run-background-work-from-a-job-queue-on-cloudflare.md). Supersedes the "Hops" point of [ADR 0024](0024-tiled-street-import.md) and the transport described in
[ADR 0028](0028-queue-draining-import-hops-and-a-cron-watchdog.md); the watchdog cron of ADR 0028 stays, as a
fallback.

## Context

A runner's background work (history pages, city discovery and matching, street imports) runs as a chain of hops,
one invocation each. Since ADR 0024 each hop was a signed POST the app sent to itself on
`/api/internal/pipeline`. Vercel treats those calls as a loop and refuses them: production logged over 16,000
`Pipeline hop answered 508` errors between 2026-12-04 and 2026-12-11, still dozens a minute on 2026-12-11. The
fallback then ran the hop inside the calling invocation, which dispatched the next one the same way, until Vercel
ended the invocation at 300 s (`Task timed out after 300 seconds`, five times in one minute that morning). The
work in flight was lost and the chain stopped until the watchdog cron found it, so a runner's first analysis or a
city's streets could stall for many minutes.

## Decision

- A hop is a message on the Vercel Queues topic `pipeline-hops` (`@vercel/queue`, `send`). Vercel delivers each
  message to `src/app/api/internal/queues/pipeline-hops/route.ts` (`handleCallback`, registered with an
  `experimentalTriggers` entry in `vercel.json`), a fresh invocation with 300 s. Vercel calls the consumer, so the
  app never calls itself and the 508 loop guard no longer applies.
- `executePipelineHop` throws when its step fails. A delivery that throws or times out is delivered again after
  30, 60, 120 then 240 s (`retryPipelineHop`); the fifth failure gives the hop up with an error log, and the
  watchdog cron restarts the runner's work later.
- The message carries the hop and an HMAC of it under `AUTH_SECRET`, valid 25 hours (`sealPipelineHop`,
  `openPipelineHop`). Vercel documents queue consumers as unreachable from the internet; the signature is a
  second lock in case a route ever is.
- Off Vercel (`VERCEL` unset: local development, CI, end-to-end tests) a hop runs in-process as before. If `send`
  itself fails, the hop runs in-process with an error log.
- `/api/internal/pipeline` and the self-call target resolution are removed.

## Options considered

### Option A — Vercel Queues (chosen)

Durable delivery with retries, no self-call, no new store to run. In public beta: the trigger type is
`queue/v2beta` and the SDK may change. Billed per operation, with 1,000,000 included on Hobby; at a few runners
that is a few thousand operations a month.

### Option B — Vercel Workflow

Durable steps with replay, built on Queues. A better fit for multi-step logic with sleeps or approvals; here each
hop already decides the next one, and rewriting the chain as a workflow would touch every step for no gain.

### Option C — Drop the in-process fallback, leave stalls to the cron

One deleted branch, no new dependency. Hops would still be refused with 508 most of the time, and every refused
hop would wait for the next cron tick: a runner's analysis would advance by ten-minute steps.

## Consequences

### Positive

- No more 508 refusals or in-process chains cut at 300 s: each hop gets its own invocation.
- A hop that fails (a Strava error, a database blip, a timeout) is retried by itself instead of waiting for the cron.

### Negative

- A new dependency in beta (`@vercel/queue` 0.12.0) and a platform trigger declared in `vercel.json`.
- Delivery is at least once: a hop can run twice. The steps already tolerate it (runs are upserted, matching uses
  `SKIP LOCKED`, imports claim their city), but a duplicated hop may repeat a few geocoding lookups.
- A hop that keeps failing stops after five deliveries; the runner then waits for the watchdog cron (ADR 0053).

### Neutral

- Local development and CI behave as before (in-process hops); queue delivery can only be observed on a Vercel
  deployment.
- No new environment variable: the SDK authenticates with the deployment's OIDC token.

## References

- `src/server/pipeline/pipeline-hop.ts`, `src/server/services/city-pipeline.ts`,
  `src/app/api/internal/queues/pipeline-hops/route.ts`, `vercel.json`
- https://vercel.com/docs/queues, https://vercel.com/docs/queues/pricing
- Vercel runtime logs, project `cityfil`, 2026-12-04 to 2026-12-11

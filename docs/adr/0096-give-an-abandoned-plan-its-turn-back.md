# 96. Give an abandoned plan its turn back

Date: 2026-12-22

## Status

Accepted. Changes how plans take turns in [ADR 0072](0072-run-the-application-in-two-durable-objects.md).

## Context

Plans run one at a time in `cityfil-plans`. The app drops an ask as soon as the runner changes their mind: another
length, another neighbourhood. Cloudflare then stops that request, and what it was waiting for never settles. The queue
waited for it, up to its safety limit of 60 seconds, and so did every ask behind it.

Measured in production with the demo account: 1.6 s for a plan alone, 62.9 s behind three plans the app had cancelled.
Crawlers reading the public loop pages stood in the same queue, first come first served.

## Decision

- A job is given the request's `signal`. Aborted while it waits, it never starts; aborted while it runs, its turn is over.
- The queue has ranks: a plan someone waits for, then the finish estimate, then public pages.
- The safety limit goes from 60 to 25 seconds. The longest plan measured took 9.

## Consequences

- An abandoned plan caught in the middle of a computation still finishes that computation: the thread is not
  interrupted.
- A public page can wait longer while runners plan.

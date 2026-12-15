import { AsyncLocalStorage } from "node:async_hooks";

import { isCloudflareWorker } from "@/server/hosts/cloudflare";

/** Outgoing calls one invocation may make on Cloudflare's free plan; every other host has no such limit. */
const CALLS_PER_INVOCATION = 50;
/**
 * Kept for what a job does once told to stop: a city's boundary and one more cell, each asked of three Overpass
 * instances twice, then a push or two.
 */
const CALLS_KEPT = 15;

const calls = new AsyncLocalStorage<{ made: number }>();

/** Runs a job with its own count of outgoing calls on Cloudflare, and as it is on a host without the limit. */
export const withCallBudget = <T>(job: () => Promise<T>) =>
  isCloudflareWorker() ? calls.run({ made: 0 }, job) : job();

/** `fetch`, counted against the job it runs in. */
export const countedFetch: typeof fetch = (input, init) => {
  const count = calls.getStore();
  if (count) count.made += 1;
  return fetch(input, init);
};

/** Whether the job should stop here and leave the rest to the next one: past the limit every call fails. */
export function isLowOnCalls(): boolean {
  const count = calls.getStore();
  return count !== undefined && count.made >= CALLS_PER_INVOCATION - CALLS_KEPT;
}

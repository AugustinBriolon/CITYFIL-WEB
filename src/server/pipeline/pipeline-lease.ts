import type { PipelineChain, PipelineLeaseRepository } from "@/server/repositories/pipeline-lease-repository";

import type { PipelineHop } from "./pipeline-hop";

/**
 * Longer than a hop (300 s) plus a queue retry, so a live chain never loses it; short enough that a dead chain's
 * runner is picked up by the watchdog cron (every 30 minutes) soon after.
 */
export const PIPELINE_LEASE_MS = 15 * 60 * 1000;

/** History pages make one chain; discovery, matching and street imports another (they hand work to each other). */
export function chainOf(kind: PipelineHop["kind"]): PipelineChain {
  return kind === "history" ? "history" : "cities";
}

type Step = (next: (kind: PipelineHop["kind"]) => void) => Promise<void>;

/**
 * Runs a hop under its chain's lease (ADR 0055). A first hop that finds the lease held is dropped: another chain
 * is already doing this runner's work. The lease is given back when the hop starts no hop of its own chain, and
 * when a first hop fails, so the queue's retry can take it again.
 */
export async function runLeasedHop(
  leases: PipelineLeaseRepository,
  hop: PipelineHop,
  dispatch: (kind: PipelineHop["kind"]) => void,
  step: Step,
): Promise<"ran" | "skipped"> {
  const chain = chainOf(hop.kind);
  if (hop.hop === 0) {
    if (!(await leases.acquire(hop.userId, chain, PIPELINE_LEASE_MS))) return "skipped";
  } else {
    await leases.renew(hop.userId, chain, PIPELINE_LEASE_MS);
  }
  let continues = false;
  try {
    await step((kind) => {
      if (chainOf(kind) === chain) continues = true;
      dispatch(kind);
    });
  } catch (error) {
    if (hop.hop === 0) await leases.release(hop.userId, chain);
    throw error;
  }
  if (!continues) await leases.release(hop.userId, chain);
  return "ran";
}

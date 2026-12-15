import { createHmac, timingSafeEqual } from "node:crypto";

import { z } from "zod";

/**
 * One step of a runner's background work. Each hop runs in its own serverless invocation, delivered by Vercel
 * Queues (ADR 0054): nested `after()` calls all share the invocation that scheduled them, so a long chain
 * (history pages, geocoding, a big city's street import) used to be cut off mid-way by the platform's time limit.
 */
export const pipelineHopSchema = z.object({
  kind: z.enum(["history", "cities", "import"]),
  userId: z.uuid(),
  /** Hops since the sync that started the chain; bounds a chain that would otherwise never settle. */
  hop: z.number().int().min(0),
});

export type PipelineHop = z.infer<typeof pipelineHopSchema>;

/** Far above any real chain (a full history is a few dozen pages); stops a stuck rematch looping forever. */
export const MAX_PIPELINE_HOPS = 400;

/** Vercel Queues topic carrying hops (ADR 0054); the consumer is `/api/internal/queues/pipeline-hops`. */
export const PIPELINE_TOPIC = "pipeline-hops";

/** Where the Cloudflare job queue delivers hops (ADR 0073). */
export const PIPELINE_HOP_PATH = "/api/internal/pipeline/hop";

/** A message lives 24 hours in the queue, retries included; an hour more covers the last delivery. */
const SIGNATURE_TTL_MS = 25 * 60 * 60 * 1000;

function sign(secret: string, body: string, expiresAt: number) {
  return createHmac("sha256", secret).update(`${expiresAt}.${body}`).digest("base64url");
}

/** `<expiresAt>.<hmac>` over the exact hop body, so a hop cannot be replayed with another user. */
export function signPipelineHop(secret: string, body: string, now: number): string {
  const expiresAt = now + SIGNATURE_TTL_MS;
  return `${expiresAt}.${sign(secret, body, expiresAt)}`;
}

export function verifyPipelineHop(secret: string, body: string, signature: string | null, now: number): boolean {
  if (!signature) return false;
  const [expiresText, mac] = signature.split(".");
  const expiresAt = Number(expiresText);
  if (!mac || !Number.isSafeInteger(expiresAt) || expiresAt < now) return false;
  const expected = Buffer.from(sign(secret, body, expiresAt));
  const actual = Buffer.from(mac);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const pipelineMessageSchema = z.object({ body: z.string(), signature: z.string() });

export type PipelineMessage = z.infer<typeof pipelineMessageSchema>;

/** The queue message for a hop. Signed although only Vercel delivers to the consumer: a second lock, not the only one. */
export function sealPipelineHop(secret: string, hop: PipelineHop, now: number): PipelineMessage {
  const body = JSON.stringify(hop);
  return { body, signature: signPipelineHop(secret, body, now) };
}

/** The hop a queue message carries, or null when it is malformed, unsigned or expired. */
export function openPipelineHop(secret: string, message: unknown, now: number): PipelineHop | null {
  const sealed = pipelineMessageSchema.safeParse(message);
  if (!sealed.success || !verifyPipelineHop(secret, sealed.data.body, sealed.data.signature, now)) return null;
  let json: unknown = null;
  try {
    json = JSON.parse(sealed.data.body);
  } catch {
    return null;
  }
  const hop = pipelineHopSchema.safeParse(json);
  return hop.success ? hop.data : null;
}

/** Deliveries of one hop before it is given up; the watchdog cron still restarts the runner's work after that. */
export const MAX_HOP_DELIVERIES = 5;

/** What the queue does with a hop that threw: try again later, doubling the wait, or give it up. */
export function retryPipelineHop(deliveryCount: number): { afterSeconds: number } | { acknowledge: true } {
  if (deliveryCount >= MAX_HOP_DELIVERIES) return { acknowledge: true };
  return { afterSeconds: Math.min(600, 30 * 2 ** (deliveryCount - 1)) };
}

export type CitiesHopState = {
  /** Geocoding still has start clusters to look up. */
  discoveryContinues: boolean;
  /** Runs still waiting to be matched against imported streets. */
  stillMatching: boolean;
  /**
   * This hop matched at least one run. Without it a run that cannot be matched (a failing query, rows another
   * chain holds) kept a chain hopping to its 400-hop cap, and every app opening started another.
   */
  matchingProgressed: boolean;
  /** One of this runner's cities is waiting for a street import (pending, or failed with attempts left). */
  importWaiting: boolean;
  /** A street import is running right now (its hop will come back here when it ends). */
  importRunning: boolean;
  /** Fewer imports run than the queue allows at once, so another one can start. */
  importSlotFree: boolean;
};

export type CitiesHopPlan = { continueCities: boolean; startImport: boolean; notify: boolean };

/** What follows a cities hop. Imports run a few at a time, beside geocoding rather than after it. */
export function planAfterCitiesHop(state: CitiesHopState): CitiesHopPlan {
  const continueCities = state.discoveryContinues || (state.stillMatching && state.matchingProgressed);
  const startImport = state.importWaiting && state.importSlotFree;
  return {
    continueCities,
    startImport,
    // Runs left unmatched are not done: the watchdog cron tries this runner again.
    notify: !continueCities && !state.stillMatching && !state.importWaiting && !state.importRunning,
  };
}

/** Deliveries of one job that ended without an answer (a crash, a limit reached) before it is dropped. */
const MAX_ATTEMPTS = 6;
const RETRY_AFTER_CRASH_MS = 60_000;

/**
 * Jobs kept in a Durable Object's storage and run one at a time by its alarm, at least once each. One job per alarm:
 * each gets its own limits.
 *
 * @typedef {{ path: string, body?: string, through?: "site" }} Job
 * @typedef {{ job: Job, dueAt: number, attempts: number }} Kept
 *
 * @param {{
 *   storage: Pick<DurableObjectStorage, "list" | "put" | "delete" | "getAlarm" | "setAlarm">,
 *   run: (job: Job, attempt: number) => Promise<{ retryAfterMs: number } | void>,
 *   now?: () => number,
 * }} dependencies
 */
export function createJobBox({ storage, run, now = Date.now }) {
  let added = 0;

  /** @returns {Promise<[string, Kept] | undefined>} the job due first; in the order they were added when equal. */
  async function next() {
    const jobs = [...(await storage.list({ prefix: "job:" }))];
    return jobs.sort(([a, { dueAt: first }], [b, { dueAt: second }]) => first - second || (a < b ? -1 : 1))[0];
  }

  return {
    /** @param {Job[]} jobs */
    async add(jobs) {
      const dueAt = now();
      for (const job of jobs) {
        const order = `${String(dueAt).padStart(15, "0")}:${String(added++).padStart(6, "0")}`;
        await storage.put(`job:${order}:${crypto.randomUUID()}`, { job, dueAt, attempts: 0 });
      }
      const alarm = await storage.getAlarm();
      if (alarm === null || alarm > dueAt) await storage.setAlarm(dueAt);
    },

    /** The object's alarm. Never throws: the platform stops calling an alarm that failed six times. */
    async work() {
      const first = await next();
      if (!first) return;
      const [key, kept] = first;
      if (kept.dueAt <= now()) {
        const attempts = kept.attempts + 1;
        // Counted before it runs, and tried again later by default: this object may not survive the job.
        await storage.put(key, { ...kept, attempts, dueAt: now() + RETRY_AFTER_CRASH_MS });
        try {
          const retry = await run(kept.job, attempts);
          if (retry) await storage.put(key, { ...kept, attempts, dueAt: now() + retry.retryAfterMs });
          else await storage.delete(key);
        } catch (error) {
          console.error(`Job ${kept.job.path} failed, delivery ${attempts}`, error);
          if (attempts >= MAX_ATTEMPTS) await storage.delete(key);
        }
      }
      const following = await next();
      if (following) await storage.setAlarm(Math.max(now(), following[1].dueAt));
    },
  };
}

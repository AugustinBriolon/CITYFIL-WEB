import { DurableObject } from "cloudflare:workers";

import { toContainer } from "./to-container.mjs";

const PORT = 8080;
const SIGTERM = 15;
/** Planning Helsinki's 15 km loop peaks at 308 MB of heap (ADR 0070), and two plans can run at once. */
const INSTANCE = { vcpu: 1, memoryMib: 2048, diskMb: 4000 };
/**
 * Longer than the half hour between two watchdog ticks, so the container stays up: its page cache lives on a disk
 * that is lost when it stops, and pipeline hops go on after the response that started them.
 */
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;
const DRAIN_TIMEOUT_MS = 10_000;

/** Same jobs and schedules as `vercel.json`. */
const CRON_PATHS = {
  "*/30 * * * *": "/api/internal/cron/pipeline",
  "0 3 * * *": "/api/internal/cron/warm-city-pages",
  "5 0 1 * *": "/api/internal/cron/freeze-season",
};

/** The one container running the application. */
export class Application extends DurableObject {
  #ready = null;

  async fetch(request) {
    // One start shared by every request waiting for it; a failed one is tried again by the next request.
    this.#ready ??= this.#start().catch((error) => {
      this.#ready = null;
      throw error;
    });
    try {
      await this.#ready;
    } catch (error) {
      console.error("Container did not start", error);
      return new Response("Service starting, try again in a moment.", { status: 503, headers: { "retry-after": "5" } });
    }
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  async #start() {
    const { container } = this.ctx;
    await this.#stopOutdated();
    if (!container.running) {
      const env = Object.fromEntries(Object.entries(this.env).filter(([, value]) => typeof value === "string"));
      container.start({ image: container.images.base, instance: INSTANCE, enableInternet: true, env });
    }
    this.ctx.waitUntil(
      container
        .monitor()
        .catch((error) => console.error("Container stopped with an error", error))
        .finally(() => (this.#ready = null)),
    );
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    await this.#waitForServer();
  }

  /** A deploy does not touch a running container: the first request after it replaces the old image. */
  async #stopOutdated() {
    const { container } = this.ctx;
    const info = container.running ? await container.inspect() : null;
    if (!info?.image || info.image === container.images.base) return;
    container.signal(SIGTERM);
    await Promise.race([container.monitor().catch(() => {}), scheduler.wait(DRAIN_TIMEOUT_MS)]);
    if (container.running) await container.destroy();
  }

  async #waitForServer() {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      try {
        const response = await this.ctx.container
          .getTcpPort(PORT)
          .fetch("http://container/robots.txt", { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // Not listening yet.
      }
      await scheduler.wait(200);
    }
    throw new Error(`No answer on port ${PORT}`);
  }
}

/** Kept in the European Union, beside the database and the runners; `wrangler dev` has no jurisdictions. */
const application = (env) =>
  (env.JURISDICTION ? env.APPLICATION.jurisdiction(env.JURISDICTION) : env.APPLICATION).getByName("application");

const worker = {
  fetch: (request, env) => application(env).fetch(toContainer(request)),

  async scheduled(controller, env) {
    const path = CRON_PATHS[controller.cron];
    if (!path) throw new Error(`No job for schedule "${controller.cron}"`);
    const response = await application(env).fetch(`http://container${path}`, {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    console.info(`${path}: ${response.status} ${await response.text()}`);
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  },
};

export default worker;

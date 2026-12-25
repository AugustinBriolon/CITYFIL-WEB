import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

import application from "../.open-next/worker.js";
import { createJobBox } from "./job-box.mjs";
import { theOne } from "./objects.mjs";

const PIPELINE = "/api/internal/cron/pipeline";

/** The schedules of wrangler.jobs.jsonc, and what each one asks the application for. */
const CRON_PATHS = {
  "*/30 * * * *": PIPELINE,
  "0 3 * * *": "/api/internal/cron/warm-city-pages",
  "5 0,12 1-9 * *": "/api/internal/cron/freeze-season",
  // 18:00 in Paris in winter, then in summer: the reminder itself checks the hour (ADR 0076).
  "0 16 * * *": "/api/internal/cron/remind-quiet-runners",
  "0 17 * * *": "/api/internal/cron/remind-quiet-runners",
};

/**
 * Each tick wakes the database, and Neon bills five minutes of compute after the last query: idle, the pipeline
 * asks again only after this long. A tick that reports work left, or a job that failed anywhere, brings it back to
 * the next tick (ADR 0077).
 */
const IDLE_PIPELINE_MS = 3 * 60 * 60 * 1000;

/** Where the application expects its API to be asked; nothing leaves Cloudflare. */
const ORIGIN = "https://app.cityfil.run";

/**
 * The same application, kept for background work (ADR 0073). In a Worker of its own: reading a city's streets is
 * heavy, and a visitor must not wait for it.
 */
export class Jobs extends DurableObject {
  #box = createJobBox({ storage: this.ctx.storage, run: (job, attempt) => this.#run(job, attempt) });

  /** Work the application left for after the answer of the job that is running. */
  #left = [];
  /** One for the object's whole life: the application keeps its database connections by it. */
  #ctx = {
    waitUntil: (work) =>
      void this.#left.push(Promise.resolve(work).catch((error) => console.error("Work after a job failed", error))),
    passThroughOnException() {},
  };

  /** @param {import("./job-box.mjs").Job[]} jobs */
  add(jobs) {
    return this.#box.add(jobs);
  }

  /** Whether the pipeline's next tick should run: it rests while it last found nothing to do. */
  async isDue() {
    return Date.now() >= ((await this.ctx.storage.get("nextTickAt")) ?? 0);
  }

  /** Something may need the pipeline: its next tick runs. */
  async wake() {
    await this.ctx.storage.put("nextTickAt", 0);
  }

  alarm() {
    return this.#box.work();
  }

  async #run({ path, body, through }, attempt) {
    const request = new Request(`${ORIGIN}${path}`, {
      method: body === undefined ? "GET" : "POST",
      body,
      headers: { authorization: `Bearer ${this.env.CRON_SECRET}`, "x-job-attempt": String(attempt) },
    });
    const response = await (through === "site" ? this.#visit(path) : this.#runToTheEnd(request)).catch(
      async (error) => {
        await this.#wakePipeline();
        throw error;
      },
    );
    if (path === PIPELINE && response.ok) {
      const more = response.headers.get("x-more-work") !== "0";
      await this.ctx.storage.put("nextTickAt", more ? 0 : Date.now() + IDLE_PIPELINE_MS);
    }
    if (!response.ok) await this.#wakePipeline();
    if (response.ok) return;
    const retryAfter = Number(response.headers.get("retry-after"));
    if (response.status === 503 && retryAfter > 0) return { retryAfterMs: retryAfter * 1000 };
    console.error(`Job ${path} answered ${response.status}`);
  }

  /** A job that failed may have left a chain of hops dead: the pipeline's next tick restarts it. */
  #wakePipeline() {
    return theOne(this.env.BOXES, this.env, PIPELINE).wake();
  }

  /** As a visitor, without the secret. The public site is on the bare domain. */
  async #visit(path) {
    const response = await this.env.WORKER_SELF_REFERENCE.fetch(`https://cityfil.run${path}`);
    await response.arrayBuffer();
    return response;
  }

  /** The answer, once the work the application left for after it (`after()`) is done too. */
  async #runToTheEnd(request) {
    this.#left = [];
    const response = await application.fetch(request, this.env, this.#ctx);
    const answer = new Response(response.body && (await response.arrayBuffer()), response);
    // Work may add work while it runs.
    for (let done = 0; done < this.#left.length; done++) await this.#left[done];
    return answer;
  }
}

export default class JobQueue extends WorkerEntrypoint {
  fetch() {
    return new Response("Not found", { status: 404 });
  }

  /** @param {string} name @param {import("./job-box.mjs").Job[]} jobs */
  async add(name, jobs) {
    await theOne(this.env.BOXES, this.env, name).add(jobs);
  }

  async scheduled(controller) {
    const path = CRON_PATHS[controller.cron];
    if (!path) throw new Error(`No job for schedule "${controller.cron}"`);
    // Decided here, without the database: a resting pipeline costs nothing.
    if (path === PIPELINE && !(await theOne(this.env.BOXES, this.env, PIPELINE).isDue())) return;
    await this.add(path, [{ path }]);
  }
}

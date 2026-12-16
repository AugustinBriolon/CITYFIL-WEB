import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

import application from "../.open-next/worker.js";
import { createJobBox } from "./job-box.mjs";
import { theOne } from "./objects.mjs";

/** The schedules of wrangler.jobs.jsonc, and what each one asks the application for. */
const CRON_PATHS = {
  "*/30 * * * *": "/api/internal/cron/pipeline",
  "0 3 * * *": "/api/internal/cron/warm-city-pages",
  "5 0 1 * *": "/api/internal/cron/freeze-season",
};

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

  alarm() {
    return this.#box.work();
  }

  async #run({ path, body, through }, attempt) {
    const request = new Request(`${ORIGIN}${path}`, {
      method: body === undefined ? "GET" : "POST",
      body,
      headers: { authorization: `Bearer ${this.env.CRON_SECRET}`, "x-job-attempt": String(attempt) },
    });
    const response = through === "site" ? await this.#visit(path) : await this.#runToTheEnd(request);
    if (response.ok) return;
    const retryAfter = Number(response.headers.get("retry-after"));
    if (response.status === 503 && retryAfter > 0) return { retryAfterMs: retryAfter * 1000 };
    console.error(`Job ${path} answered ${response.status}`);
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
    await this.add(path, [{ path }]);
  }
}

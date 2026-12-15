import { DurableObject } from "cloudflare:workers";

import application from "../.open-next/worker.js";
import { mayPlanRoute, toApplication } from "./requests.mjs";

/** Same jobs and schedules as `vercel.json`. */
const CRON_PATHS = {
  "*/30 * * * *": "/api/internal/cron/pipeline",
  "0 3 * * *": "/api/internal/cron/warm-city-pages",
  "5 0 1 * *": "/api/internal/cron/freeze-season",
};

/**
 * The whole application in one Durable Object (ADR 0072): a request may compute for seconds there, against 10 ms in a
 * Worker of the free plan, and the database pool lives on from one request to the next.
 */
export class Site extends DurableObject {
  fetch(request) {
    return application.fetch(request, this.env, this.ctx);
  }
}

/** Kept in the European Union, beside the database and the runners; `wrangler dev` has no jurisdictions. */
function theOne(namespace, env) {
  return (env.JURISDICTION ? namespace.jurisdiction(env.JURISDICTION) : namespace).getByName("one");
}

const worker = {
  fetch: (request, env) => theOne(mayPlanRoute(request) ? env.PLANS : env.SITE, env).fetch(toApplication(request)),

  async scheduled(controller, env) {
    const path = CRON_PATHS[controller.cron];
    if (!path) throw new Error(`No job for schedule "${controller.cron}"`);
    const response = await theOne(env.SITE, env).fetch(`https://app.cityfil.run${path}`, {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    console.info(`${path}: ${response.status} ${await response.text()}`);
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  },
};

export default worker;

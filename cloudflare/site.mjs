import { DurableObject } from "cloudflare:workers";

import application from "../.open-next/worker.js";
import { theOne } from "./objects.mjs";
import { mayPlanRoute, toApplication, toHttps, toVisitor, turnAwayCrawlers } from "./requests.mjs";

/**
 * The whole application in one Durable Object (ADR 0072): a request may compute for seconds there, against 10 ms in a
 * Worker of the free plan, and the database pool lives on from one request to the next.
 */
export class Site extends DurableObject {
  fetch(request) {
    return application.fetch(request, this.env, this.ctx);
  }
}

const worker = {
  async fetch(request, env) {
    // `wrangler dev` (no jurisdiction) answers over plain HTTP.
    const answered = (env.JURISDICTION && toHttps(request)) || turnAwayCrawlers(request);
    if (answered) return answered;
    const response = await theOne(mayPlanRoute(request) ? env.PLANS : env.SITE, env).fetch(toApplication(request));
    return toVisitor(request, response);
  },
};

export default worker;

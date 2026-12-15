import { DurableObject } from "cloudflare:workers";

import application from "../.open-next/worker.js";
import { theOne } from "./objects.mjs";
import { mayPlanRoute, toApplication } from "./requests.mjs";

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
  fetch: (request, env) => theOne(mayPlanRoute(request) ? env.PLANS : env.SITE, env).fetch(toApplication(request)),
};

export default worker;

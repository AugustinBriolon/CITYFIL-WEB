import { DurableObject } from "cloudflare:workers";

import application from "../.open-next/worker.js";
import { planningRank } from "./requests.mjs";
import { createTurns } from "./turns.mjs";

/**
 * The same application, kept for the requests that plan a route. In a Worker of its own: objects of one Worker can
 * share 128 MB and a thread, and a plan would make every other visitor wait.
 */
export class Plans extends DurableObject {
  #inTurn = createTurns();

  fetch(request) {
    const plan = async () => {
      const response = await application.fetch(request, this.env, this.ctx);
      // Read to the end before the next turn: a page still being written may still be planning.
      return new Response(response.body && (await response.arrayBuffer()), response);
    };
    return this.#inTurn(plan, { rank: planningRank(request), signal: request.signal });
  }
}

const worker = { fetch: () => new Response("Not found", { status: 404 }) };

export default worker;

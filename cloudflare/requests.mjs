/**
 * The requests that may plan a route: seconds of computation on a large city (ADR 0072). A loop page or its files are
 * planned when the page cache has none; `/plan` plans in a Server Action, which is a POST.
 */
const PLANNING_PATH =
  /^\/(?:api\/mobile\/cities\/(?:plan|\d+\/finish)|fr\/courir\/[^/]+\/parcours-[^/]+(?:\/trace\.(?:gpx|svg))?)\/?$/;

/** @param {Request} request */
export function mayPlanRoute(request) {
  const { pathname } = new URL(request.url);
  return PLANNING_PATH.test(pathname) || (pathname === "/plan" && request.method === "POST");
}

/**
 * The visitor's request as the application must see it: with address headers a visitor cannot forge.
 *
 * @param {Request} request
 */
export function toApplication(request) {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
  headers.set("x-forwarded-host", url.host);
  // Rate limits count by this address: a visitor's own value must not survive.
  headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") ?? "unknown");
  headers.delete("x-real-ip");
  return new Request(request, { headers });
}

/** The names the product is served at; anything else (a test name, workers.dev) is kept out of search engines. */
const PUBLIC_HOSTS = new Set(["cityfil.run", "app.cityfil.run"]);

/**
 * What a crawler gets on a test name: told to go away, without waking the application or the database.
 *
 * @param {Request} request
 * @returns {Response | null} the answer, or null when the request goes to the application
 */
export function turnAwayCrawlers(request) {
  const { hostname, pathname } = new URL(request.url);
  if (PUBLIC_HOSTS.has(hostname)) return null;
  if (pathname === "/robots.txt")
    return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } });
  return null;
}

/** On a test name, every answer asks search engines to leave it out. @param {Request} request @param {Response} response */
export function markTestAnswer(request, response) {
  if (PUBLIC_HOSTS.has(new URL(request.url).hostname)) return response;
  const marked = new Response(response.body, response);
  marked.headers.set("x-robots-tag", "noindex, nofollow");
  return marked;
}

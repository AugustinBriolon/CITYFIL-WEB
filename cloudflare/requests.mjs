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
 * Who plans first when several wait: a runner looking at a spinner, then the estimate their app shows beside it, then
 * the public loop pages, mostly read by crawlers.
 *
 * @param {Request} request
 */
export function planningRank(request) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/fr/")) return 2;
  return /\/finish\/?$/.test(pathname) ? 1 : 0;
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

/** A visitor who came without encryption is sent to the same address with it. @param {Request} request */
export function toHttps(request) {
  const url = new URL(request.url);
  if (url.protocol === "https:") return null;
  url.protocol = "https:";
  return new Response(null, { status: 308, headers: { location: url.href } });
}

/**
 * The application's answer as a visitor must get it. Next.js tells a shared cache how long to keep a page
 * (`s-maxage`, up to a year); that cache is the application's own, so a browser is told to ask again each time. On a
 * test name, search engines are asked to leave the page out.
 *
 * @param {Request} request
 * @param {Response} response
 */
export function toVisitor(request, response) {
  const answer = new Response(response.body, response);
  if (answer.headers.get("cache-control")?.includes("s-maxage"))
    answer.headers.set("cache-control", "public, max-age=0, must-revalidate");
  if (!PUBLIC_HOSTS.has(new URL(request.url).hostname)) answer.headers.set("x-robots-tag", "noindex, nofollow");
  return answer;
}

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

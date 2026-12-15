/**
 * The visitor's request as the container must see it: plain HTTP, with headers a visitor cannot forge.
 *
 * @param {Request} request
 */
export function toContainer(request) {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
  headers.set("x-forwarded-host", url.host);
  // Rate limits count by this address: a visitor's own value must not survive.
  headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") ?? "unknown");
  headers.delete("x-real-ip");
  url.protocol = "http:";
  return new Request(new Request(url, request), { headers });
}

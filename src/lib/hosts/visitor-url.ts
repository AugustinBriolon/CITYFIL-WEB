/**
 * The address the visitor asked for. In a container `request.url` names the server's own address
 * (`http://localhost:8080`), so the host and protocol come from the headers the host in front passes on (ADR 0070).
 */
export function visitorUrl(request: Request): URL {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (!host) return url;
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (protocol === "http" || protocol === "https") url.protocol = protocol;
  // Setting a host without a port keeps the old port.
  url.port = "";
  url.host = host;
  return url;
}

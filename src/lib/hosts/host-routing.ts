/** Pages the landing host serves; API routes, `.well-known` and files never reach the proxy. */
const SITE_PATHS = [
  "/fr",
  "/privacy",
  "/support",
  "/compare",
  "/citystrides-alternatives",
  "/press",
  "/run-every-street",
  "/invite",
  "/share",
  "/opengraph-image",
];
/** Pages the web app host serves. */
const APP_PATHS = ["/login", "/globe", "/plan", "/account", "/settings", "/admin", "/opengraph-image"];
/** Site pages the app links to with a relative path: on the app host they go to the site. */
const SITE_PAGES_LINKED_FROM_APP = ["/privacy", "/support"];

function startsWithAny(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** A link into the web app: absolute on the app host once it is configured, relative everywhere else. */
export function appUrl(path: string, appHost: string | undefined): string {
  return appHost?.startsWith("app.") ? `https://${appHost}${path}` : path;
}

/**
 * Where a request must go once the web app lives on its own host (`APP_HOST`, e.g. app.cityfil.run) and the
 * landing on the bare domain. Null keeps the request where it is.
 *
 * The app host serves only its own pages: anything else opens the globe. The landing host sends the app's pages
 * home and lets every other address through, so an address that does not exist answers 404 rather than a
 * redirect search engines would keep retrying.
 * Only the two production hosts are ever redirected: previews, localhost and other aliases serve every page.
 */
export function hostRedirect(url: URL, appHost: string | undefined): URL | null {
  if (!appHost?.startsWith("app.")) return null;
  const siteHost = appHost.slice("app.".length);
  const { hostname, pathname } = url;

  if (hostname === appHost) {
    if (startsWithAny(pathname, SITE_PAGES_LINKED_FROM_APP)) return new URL(pathname, `https://${siteHost}`);
    return startsWithAny(pathname, APP_PATHS) ? null : new URL("/globe", url);
  }
  if (hostname === siteHost || hostname === `www.${siteHost}`) {
    return startsWithAny(pathname, APP_PATHS) && !startsWithAny(pathname, SITE_PATHS) ? new URL("/", url) : null;
  }
  return null;
}

import type { NextConfig } from "next";

import { IOS_APP_STORE_URL } from "./src/lib/ios-app-store";

/**
 * Built from what the pages were seen to load, not from a guess: everything comes from this site except the
 * CARTO basemap (style, tiles, glyphs), and avatars, which Strava serves from hosts it does not list.
 *
 * `script-src` keeps 'unsafe-inline' because every page carries inline scripts from Next, and a nonce would force
 * every page to be rendered on demand, the city pages and guides included. So this policy does not stop an injected
 * inline script: what it stops is that script loading code from elsewhere or sending data anywhere but here.
 *
 * Browsers post what it refuses to `/api/csp-report`. To stop refusing without losing the reports, rename the
 * header below to `Content-Security-Policy-Report-Only`.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://www.strava.com",
  "frame-ancestors 'none'",
  "report-uri /api/csp-report",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
];

const nextConfig: NextConfig = {
  // LAN/phone testing: Next blocks /_next HMR + RSC debug on non-localhost hosts
  // unless listed here — without it MapLibre never finishes hydrating (stuck loader dots).
  allowedDevOrigins: ["192.168.*.*"],
  // Left out of the bundle so that a Cloudflare build picks the driver's own Workers version: the Node one cannot open
  // an encrypted connection there (ADR 0072).
  serverExternalPackages: ["postgres"],
  // City guides are read from disk at render time: ship them with the city page (ADR 0039).
  outputFileTracingIncludes: { "/fr/courir/[ville]": ["./content/city-guides/*.md"] },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    // The French guide moved to a French address (ADR 0038); 301 so search engines carry its ranking over.
    return [
      { source: "/fr/run-every-street", destination: "/fr/courir-toutes-les-rues", statusCode: 301 },
      // The city sitemap was split by family (ADR 0116): search consoles may still ask for the old address.
      { source: "/fr/courir/sitemap.xml", destination: "/sitemap-index.xml", statusCode: 301 },
      // The link on Strava copies of runs (ADR 0106). Temporary, so it can lead elsewhere later.
      { source: "/app", destination: IOS_APP_STORE_URL, statusCode: 302 },
    ];
  },
};

export default nextConfig;

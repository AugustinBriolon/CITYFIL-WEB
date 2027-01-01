import { SITEMAPS } from "@/lib/sitemaps";

export const dynamic = "force-static";

/** Every sitemap of the site, listed once: the one address to give search consoles and `robots.txt`. */
export function GET() {
  const entries = SITEMAPS.map((url) => `<sitemap><loc>${url}</loc></sitemap>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</sitemapindex>`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}

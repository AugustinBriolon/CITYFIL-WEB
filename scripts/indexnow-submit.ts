/**
 * Submits every address of the live sitemaps to IndexNow: run once after the key file is deployed, then again
 * only after a large change (the nightly cron announces the cities each day touches).
 * Usage: pnpm indexnow:submit
 */
import { submitToIndexNow } from "../src/lib/indexnow";
import { SITE_URL } from "../src/lib/site-url";

const SITEMAPS = [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/fr/courir/sitemap.xml`];

async function main() {
  const pages = await Promise.all(SITEMAPS.map(async (sitemap) => (await fetch(sitemap)).text()));
  const urls = pages.flatMap((xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? ""));
  console.log(`${urls.length} addresses, IndexNow status ${await submitToIndexNow(urls)}`);
}

void main();

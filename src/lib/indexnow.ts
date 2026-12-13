import { SITE_URL } from "@/lib/site-url";

/**
 * IndexNow key (indexnow.org): public by design, proven by the file `public/<key>.txt`. Bing, which also feeds
 * ChatGPT search and Copilot, reads submitted addresses within minutes instead of waiting for its next crawl.
 */
export const INDEXNOW_KEY = "055b52c342fe31b875a3a2e8ace566c0";
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
/** The protocol's limit for one request. */
const MAX_URLS = 10_000;

/** The body of one IndexNow submission; addresses of another host are dropped, the protocol refuses them. */
export function indexNowBody(urls: readonly string[]) {
  return {
    host: new URL(SITE_URL).host,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`,
    urlList: urls.filter((url) => url.startsWith(`${SITE_URL}/`) || url === SITE_URL).slice(0, MAX_URLS),
  };
}

/** Tells IndexNow these addresses are new or changed. Returns the HTTP status, 0 when there was nothing to send. */
export async function submitToIndexNow(urls: readonly string[], send: typeof fetch = fetch): Promise<number> {
  const body = indexNowBody(urls);
  if (body.urlList.length === 0) return 0;
  const response = await send(INDEXNOW_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  return response.status;
}

/** Items changed since `since`, for a nightly submission of what the day touched. */
export function changedSince<Item extends { updatedAt: string }>(items: readonly Item[], since: Date): Item[] {
  return items.filter((item) => new Date(item.updatedAt) >= since);
}

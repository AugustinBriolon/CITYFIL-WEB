import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Whether this runs in a Cloudflare Worker (`cloudflare/`, ADR 0072) rather than in Node. */
export const isCloudflareWorker = () => globalThis.navigator?.userAgent === "Cloudflare-Workers";

/** What `cloudflare/wrangler*.jsonc` binds to the Worker under this name; undefined on any other host. */
export function findBinding<T>(name: string): T | undefined {
  try {
    return (getCloudflareContext().env as unknown as Record<string, T | undefined>)[name];
  } catch {
    return undefined;
  }
}

/** What stands for the Durable Object this request runs in: the same for all of its requests; undefined elsewhere. */
export function findDurableObject(): object | undefined {
  try {
    return getCloudflareContext().ctx;
  } catch {
    return undefined;
  }
}

import type { StreetBucket } from "@/server/streets/bound-city-street-files";

/**
 * Bump when a cached value changes shape: a value written by an older deploy is read by the new one (ADR 0088).
 */
export const PUBLIC_CACHE_VERSION = 1;

type Stored<T> = { storedAt: number; value: T };

type Dependencies = {
  /** The bucket of this invocation, or none (local runs, tests): then values come from `fallback`. */
  findBucket: () => StreetBucket | undefined;
  /** The cache to use without a bucket: Next's own, which is enough where deploys do not reset it. */
  fallback: <A extends unknown[], R>(
    compute: (...args: A) => Promise<R>,
    name: string,
    maxAgeSeconds: number,
  ) => (...args: A) => Promise<R>;
  now?: () => number;
};

export const bucketCacheKey = (name: string, args: readonly unknown[]) =>
  `public-pages/v${PUBLIC_CACHE_VERSION}/${name}/${encodeURIComponent(JSON.stringify(args))}.json`;

/**
 * Values of the public pages kept in the bucket rather than in Next's cache, whose keys carry the build: every deploy
 * emptied it, and a crawler going through the cities after one woke the database for each (ADR 0088). Read without
 * the database while fresh; computed again, once, when stale or missing. A null is kept like any value: a crawler
 * asking for a city that does not exist need not wake the database either.
 */
export function createBucketCache({ findBucket, fallback, now = Date.now }: Dependencies) {
  return function cached<A extends unknown[], R>(
    name: string,
    maxAgeSeconds: number,
    compute: (...args: A) => Promise<R>,
  ): (...args: A) => Promise<R> {
    const withoutBucket = fallback(compute, name, maxAgeSeconds);
    return async (...args) => {
      const bucket = findBucket();
      if (!bucket) return withoutBucket(...args);
      const key = bucketCacheKey(name, args);
      const stored = await bucket
        .get(key)
        .then(async (file) =>
          file ? (JSON.parse(new TextDecoder().decode(await file.arrayBuffer())) as Stored<R>) : null,
        )
        .catch((error: unknown) => {
          console.warn(`Public cache unreadable: ${key}`, error);
          return null;
        });
      if (stored && now() - stored.storedAt < maxAgeSeconds * 1000) return stored.value;
      const value = await compute(...args);
      const written: Stored<R> = { storedAt: now(), value };
      await bucket
        .put(key, new TextEncoder().encode(JSON.stringify(written)))
        .catch((error: unknown) => console.warn(`Public cache not written: ${key}`, error));
      return value;
    };
  };
}

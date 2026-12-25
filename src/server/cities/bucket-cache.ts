import type { StreetBucket } from "@/server/streets/bound-city-street-files";

/**
 * Bump when a cached value changes shape: a value written by an older deploy is read by the new one (ADR 0088).
 * Archived cities' frozen pages are found under it and cannot be computed again: move them first (ADR 0089).
 */
export const PUBLIC_CACHE_VERSION = 1;

/** `frozen`: kept until forgotten, for a city whose streets left the database (ADR 0089). */
type Stored<T> = { storedAt: number; value: T; frozen?: true };

/** What is used of the Worker's R2 binding. */
export type CacheBucket = StreetBucket & { delete: (key: string) => Promise<unknown> };

/** A cached loader, which can also keep its value for good, or drop it. */
export type CachedLoader<A extends unknown[], R> = ((...args: A) => Promise<R>) & {
  /** Computes the value now and keeps it until forgotten; false without a bucket to keep it in. */
  freeze: (...args: A) => Promise<boolean>;
  /** The value kept for good, or undefined: never computes one. */
  frozen: (...args: A) => Promise<R | undefined>;
  /** Drops the kept value, frozen or not, so the next read computes it. */
  forget: (...args: A) => Promise<void>;
};

type Dependencies = {
  /** The bucket of this invocation, or none (local runs, tests): then values come from `fallback`. */
  findBucket: () => CacheBucket | undefined;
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
  ): CachedLoader<A, R> {
    const withoutBucket = fallback(compute, name, maxAgeSeconds);

    async function store(bucket: CacheBucket, key: string, stored: Stored<R>) {
      await bucket.put(key, new TextEncoder().encode(JSON.stringify(stored)));
    }

    async function read(bucket: CacheBucket, key: string) {
      const file = await bucket.get(key);
      return file ? (JSON.parse(new TextDecoder().decode(await file.arrayBuffer())) as Stored<R>) : null;
    }

    async function load(...args: A): Promise<R> {
      const bucket = findBucket();
      if (!bucket) return withoutBucket(...args);
      const key = bucketCacheKey(name, args);
      const stored = await read(bucket, key).catch((error: unknown) => {
        console.warn(`Public cache unreadable: ${key}`, error);
        return null;
      });
      if (stored && (stored.frozen || now() - stored.storedAt < maxAgeSeconds * 1000)) return stored.value;
      const value = await compute(...args);
      await store(bucket, key, { storedAt: now(), value }).catch((error: unknown) =>
        console.warn(`Public cache not written: ${key}`, error),
      );
      return value;
    }

    return Object.assign(load, {
      async freeze(...args: A) {
        const bucket = findBucket();
        if (!bucket) return false;
        await store(bucket, bucketCacheKey(name, args), {
          storedAt: now(),
          value: await compute(...args),
          frozen: true,
        });
        return true;
      },
      async frozen(...args: A) {
        const bucket = findBucket();
        const stored = bucket && (await read(bucket, bucketCacheKey(name, args)));
        return stored?.frozen ? stored.value : undefined;
      },
      async forget(...args: A) {
        await findBucket()?.delete(bucketCacheKey(name, args));
      },
    });
  };
}

import { describe, expect, it, vi } from "vitest";

import { bucketCacheKey, createBucketCache } from "./bucket-cache";

function memoryBucket() {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    get: vi.fn(async (key: string) => {
      const bytes = files.get(key);
      return bytes ? { arrayBuffer: async () => new Uint8Array(bytes).buffer } : null;
    }),
    put: vi.fn(async (key: string, value: Uint8Array) => {
      files.set(key, value);
    }),
    delete: vi.fn(async (key: string) => files.delete(key)),
  };
}

function setUp(bucket: ReturnType<typeof memoryBucket> | undefined) {
  let clock = 1_000_000;
  const fellBack: unknown[][] = [];
  const fallback =
    <A extends unknown[], R>(compute: (...args: A) => Promise<R>, name: string, maxAgeSeconds: number) =>
    (...args: A) => {
      fellBack.push([compute, name, maxAgeSeconds]);
      return compute(...args);
    };
  const cached = createBucketCache({ findBucket: () => bucket, fallback, now: () => clock });
  const compute = vi.fn(async (slug: string) => (slug === "nowhere" ? null : { slug, at: clock }));
  return {
    load: cached("city-page", 60, compute),
    compute,
    fellBack,
    tick: (seconds: number) => {
      clock += seconds * 1000;
    },
  };
}

describe("bucket cache", () => {
  it("asks the database once, then answers from the bucket while the value is fresh", async () => {
    const bucket = memoryBucket();
    const { load, compute, tick } = setUp(bucket);

    const first = await load("paris");
    tick(59);
    expect(await load("paris")).toEqual(first);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(bucket.files.has(bucketCacheKey("city-page", ["paris"]))).toBe(true);
  });

  it("computes a stale value again and keeps the new one", async () => {
    const bucket = memoryBucket();
    const { load, compute, tick } = setUp(bucket);

    await load("paris");
    tick(61);
    const second = await load("paris");
    tick(1);
    expect(await load("paris")).toEqual(second);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("keeps a city that does not exist, so a crawler asking again does not reach the database", async () => {
    const { load, compute } = setUp(memoryBucket());

    expect(await load("nowhere")).toBeNull();
    expect(await load("nowhere")).toBeNull();
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("keeps each set of arguments apart", async () => {
    const { load, compute } = setUp(memoryBucket());

    await load("paris");
    await load("lyon");
    expect(compute.mock.calls.map(([slug]) => slug)).toEqual(["paris", "lyon"]);
  });

  it("computes the value when the bucket cannot be read or written", async () => {
    const bucket = memoryBucket();
    bucket.get.mockRejectedValueOnce(new Error("down"));
    bucket.put.mockRejectedValueOnce(new Error("down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { load } = setUp(bucket);

    expect(await load("paris")).toMatchObject({ slug: "paris" });
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("uses Next's cache where there is no bucket", async () => {
    const { load, compute, fellBack } = setUp(undefined);

    expect(await load("paris")).toMatchObject({ slug: "paris" });
    expect(fellBack).toEqual([[compute, "city-page", 60]]);
  });

  it("keeps a frozen value past its age, until it is forgotten", async () => {
    const { load, compute, tick } = setUp(memoryBucket());

    expect(await load.freeze("paris")).toBe(true);
    tick(365 * 24 * 60 * 60);
    await load("paris");
    expect(compute).toHaveBeenCalledTimes(1);

    await load.forget("paris");
    await load("paris");
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("gives a frozen value, never one merely kept, and computes none", async () => {
    const { load, compute } = setUp(memoryBucket());

    await load("paris");
    expect(await load.frozen("paris")).toBeUndefined();
    expect(await load.frozen("lyon")).toBeUndefined();
    await load.freeze("paris");
    expect(await load.frozen("paris")).toMatchObject({ slug: "paris" });
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("cannot freeze without a bucket", async () => {
    const { load } = setUp(undefined);
    expect(await load.freeze("paris")).toBe(false);
  });
});

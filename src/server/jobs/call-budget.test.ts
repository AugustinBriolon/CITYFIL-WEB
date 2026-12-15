import { afterEach, describe, expect, it, vi } from "vitest";

import { countedFetch, isLowOnCalls, withCallBudget } from "./call-budget";

describe("call budget", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const callTimes = async (times: number) => {
    for (let call = 0; call < times; call++) await countedFetch("https://example.org");
  };

  it("runs low after 35 calls on Cloudflare, each job counting its own", async () => {
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response()),
    );

    const [busy, quiet] = await Promise.all([
      withCallBudget(async () => {
        await callTimes(34);
        const before = isLowOnCalls();
        await callTimes(1);
        return [before, isLowOnCalls()];
      }),
      withCallBudget(async () => {
        await callTimes(3);
        return isLowOnCalls();
      }),
    ]);

    expect(busy).toEqual([false, true]);
    expect(quiet).toBe(false);
  });

  it("never runs low on another host", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response()),
    );

    const low = await withCallBudget(async () => {
      await callTimes(60);
      return isLowOnCalls();
    });

    expect(low).toBe(false);
  });
});

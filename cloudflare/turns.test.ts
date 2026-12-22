/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTurns } from "./turns.mjs";

describe("createTurns", () => {
  afterEach(() => void vi.useRealTimers());

  it("starts a job only once the one before is over, even when it failed", async () => {
    const inTurn = createTurns();
    const events: string[] = [];
    const job = (name: string, fails = false) =>
      inTurn(async () => {
        events.push(`${name} starts`);
        await new Promise((resolve) => setTimeout(resolve, 1));
        events.push(`${name} ends`);
        if (fails) throw new Error(name);
        return name;
      });

    const results = await Promise.allSettled([job("a"), job("b", true), job("c")]);

    expect(events).toEqual(["a starts", "a ends", "b starts", "b ends", "c starts", "c ends"]);
    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });

  it("stops waiting for a job that hangs", async () => {
    vi.useFakeTimers();
    const inTurn = createTurns(1000);
    void inTurn(() => new Promise(() => {}));
    const next = inTurn(async () => "served");

    await vi.advanceTimersByTimeAsync(1000);

    await expect(next).resolves.toBe("served");
  });

  it("gives the turn back at once when the visitor leaves in the middle of a job", async () => {
    const inTurn = createTurns();
    const visitor = new AbortController();
    // Cloudflare stops the request: what it was waiting for never settles.
    const left = inTurn(() => new Promise(() => {}), { signal: visitor.signal });
    const next = inTurn(async () => "served");
    await Promise.resolve();

    visitor.abort();

    await expect(left).rejects.toThrow("The visitor left");
    await expect(next).resolves.toBe("served");
  });

  it("never starts a job whose visitor left while it waited", async () => {
    const inTurn = createTurns();
    const visitor = new AbortController();
    const job = vi.fn(async () => "planned");
    let finish = () => {};
    const running = inTurn(() => new Promise<void>((resolve) => (finish = resolve)));
    const left = inTurn(job, { signal: visitor.signal });
    await Promise.resolve();

    visitor.abort();
    await expect(left).rejects.toThrow("The visitor left");
    finish();
    await running;
    await inTurn(async () => {});

    expect(job).not.toHaveBeenCalled();
    await expect(inTurn(job, { signal: visitor.signal })).rejects.toThrow("The visitor left");
  });

  it("serves the lowest rank first, in the order they came", async () => {
    const inTurn = createTurns();
    const served: string[] = [];
    const ask = (name: string, rank: number) => inTurn(async () => void served.push(name), { rank });

    await Promise.all([ask("running", 2), ask("page", 2), ask("estimate", 1), ask("plan", 0), ask("plan 2", 0)]);

    expect(served).toEqual(["running", "plan", "plan 2", "estimate", "page"]);
  });
});

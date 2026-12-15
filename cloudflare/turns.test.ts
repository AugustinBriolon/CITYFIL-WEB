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
});

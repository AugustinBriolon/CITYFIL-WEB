import { describe, expect, it } from "vitest";

import { createGate, forEachInLanes } from "./in-lanes";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("forEachInLanes", () => {
  it("runs every item, never more than the lanes at once", async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];

    await forEachInLanes([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      running += 1;
      most = Math.max(most, running);
      await tick();
      running -= 1;
      done.push(item);
    });

    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(most).toBe(3);
  });

  it("starts nothing after a failure, waits for what runs, then rejects with the first failure", async () => {
    const started: number[] = [];
    let finished = 0;

    const outcome = forEachInLanes([1, 2, 3, 4, 5], 2, async (item) => {
      started.push(item);
      if (item === 1) throw new Error("first");
      await tick();
      finished += 1;
    });

    await expect(outcome).rejects.toThrow("first");
    expect(started).toEqual([1, 2]);
    expect(finished).toBe(1);
  });

  it("does nothing for no items", async () => {
    await expect(forEachInLanes([], 4, async () => {})).resolves.toBeUndefined();
  });
});

describe("createGate", () => {
  it("lets through at most its size at once, in the order calls came", async () => {
    const through = createGate(2);
    let running = 0;
    let most = 0;
    const order: number[] = [];

    await Promise.all(
      [1, 2, 3, 4, 5].map((item) =>
        through(async () => {
          running += 1;
          most = Math.max(most, running);
          order.push(item);
          await tick();
          running -= 1;
        }),
      ),
    );

    expect(most).toBe(2);
    expect(order).toEqual([1, 2, 3, 4, 5]);
  });

  it("frees its place when a call fails", async () => {
    const through = createGate(1);

    await expect(through(async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    await expect(through(async () => "next")).resolves.toBe("next");
  });
});

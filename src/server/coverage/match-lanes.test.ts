import { describe, expect, it } from "vitest";

import { matchInLanes } from "./match-lanes";

/** A queue of `pending` runs matched `batchSize` at a time; records how many batches ran at once. */
function fakeMatcher(pending: number, batchSize: number) {
  const state = { pending, running: 0, mostAtOnce: 0, batches: 0 };
  const matchBatch = async () => {
    const taken = Math.min(batchSize, state.pending);
    state.pending -= taken;
    state.batches += 1;
    state.running += 1;
    state.mostAtOnce = Math.max(state.mostAtOnce, state.running);
    await Promise.resolve();
    state.running -= 1;
    return taken;
  };
  return { state, matchBatch };
}

describe("matchInLanes", () => {
  it("matches every pending run, several batches at once", async () => {
    const { state, matchBatch } = fakeMatcher(200, 32);

    expect(await matchInLanes(matchBatch, 100, 3)).toBe(200);
    expect(state.pending).toBe(0);
    expect(state.mostAtOnce).toBe(3);
  });

  it("starts no more batches than allowed", async () => {
    const { state, matchBatch } = fakeMatcher(1000, 32);

    expect(await matchInLanes(matchBatch, 4, 3)).toBe(128);
    expect(state.batches).toBe(4);
  });

  it("stops each lane at its first empty batch", async () => {
    const { state, matchBatch } = fakeMatcher(0, 32);

    expect(await matchInLanes(matchBatch, 100, 3)).toBe(0);
    expect(state.batches).toBe(3);
  });
});

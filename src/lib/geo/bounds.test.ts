import { describe, expect, it } from "vitest";

import { boundsOfPositions } from "./bounds";

describe("boundsOfPositions", () => {
  it("boxes a history of hundreds of thousands of points", () => {
    const positions = Array.from({ length: 300_000 }, (_, index) => [2 + index / 1e6, 48 - index / 1e6]);
    expect(boundsOfPositions(positions)).toEqual([
      [2, 48 - 0.299999],
      [2.299999, 48],
    ]);
  });

  it("has no box without a position", () => {
    expect(boundsOfPositions([])).toBeNull();
  });
});

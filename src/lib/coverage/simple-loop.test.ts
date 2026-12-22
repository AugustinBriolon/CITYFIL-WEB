import { describe, expect, it } from "vitest";

import { simpleLoops, type Stretch } from "./simple-loop";

type Point = readonly [number, number];

/** A street map drawn from its crossings, in metres, and the streets that join them. */
function map(at: readonly Point[], streets: readonly (readonly [number, number, { run?: boolean }?])[]) {
  const stretches: Stretch[] = streets.flatMap(([a, b, { run = false } = {}], street) =>
    [
      [a, b],
      [b, a],
    ].map(([from, to]) => {
      const [[fromX, fromY], [toX, toY]] = [at[from!]!, at[to!]!];
      const meters = Math.hypot(toX - fromX, toY - fromY);
      const steps = Math.max(1, Math.ceil(meters / 8));
      const heading = ((Math.atan2(toX - fromX, toY - fromY) * 180) / Math.PI + 360) % 360;
      return {
        from: from!,
        to: to!,
        meters,
        worth: run ? 0 : meters,
        streets: [street],
        otherSides: [],
        headingOut: heading,
        headingIn: heading,
        points: Array.from({ length: steps + 1 }, (_, step): Point => [
          fromX + ((toX - fromX) * step) / steps,
          fromY + ((toY - fromY) * step) / steps,
        ]),
      };
    }),
  );
  return { stretches, crossings: at.length };
}

/** Square blocks of 100 m, `size` a side; crossing (x, y) is `y * (size + 1) + x`. */
function town(size: number) {
  const at: Point[] = [];
  const streets: [number, number][] = [];
  for (let y = 0; y <= size; y++)
    for (let x = 0; x <= size; x++) {
      const here = at.push([x * 100, y * 100]) - 1;
      if (x < size) streets.push([here, here + 1]);
      if (y < size) streets.push([here, here + size + 1]);
    }
  return map(at, streets);
}

describe("simpleLoops", () => {
  it("passes every crossing once, and comes back to the start at about the length asked", () => {
    const { stretches, crossings } = town(12);
    const home = 6 * 13 + 6;

    const loops = simpleLoops(stretches, { crossings, home, meters: 5_000 });

    expect(loops.length).toBeGreaterThan(1);
    for (const { stem, ring, meters } of loops) {
      expect(stem).toEqual([]);
      const passed = ring.map((index) => stretches[index]!.to);
      expect(new Set(passed).size).toBe(passed.length);
      expect(passed.at(-1)).toBe(home);
      expect(stretches[ring[0]!]!.from).toBe(home);
      ring.slice(1).forEach((index, step) => expect(stretches[index]!.from).toBe(passed[step]));
      expect(meters).toBeGreaterThan(4_000);
      expect(meters).toBeLessThanOrEqual(5_000 * 1.08);
    }
  });

  it("goes to the nearest loop and back when the start is at the end of a lane, and nowhere else twice", () => {
    // 0 --- 1, then a square 1-2-3-4.
    const { stretches, crossings } = map(
      [
        [0, 0],
        [0, 300],
        [500, 300],
        [500, 900],
        [0, 900],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 1],
      ],
    );

    const [loop] = simpleLoops(stretches, { crossings, home: 0, meters: 3_000 });

    expect(loop!.stem.map((index) => stretches[index]!.to)).toEqual([1]);
    expect(loop!.ring.map((index) => stretches[index]!.to).sort()).toEqual([1, 2, 3, 4]);
    expect(loop!.back.map((index) => stretches[index]!.to)).toEqual([0]);
    expect(loop!.meters).toBe(2 * 300 + 2_200);
  });

  it("comes back to a start off the big loop by the other side of its block, not the way it went", () => {
    // The start is on a block, 0-1-2-3, that touches the big loop, 2-4-5-6, at crossing 2 alone.
    const { stretches, crossings } = map(
      [
        [0, 0],
        [200, 0],
        [200, 200],
        [0, 200],
        [900, 200],
        [900, 900],
        [200, 900],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [2, 4],
        [4, 5],
        [5, 6],
        [6, 2],
      ],
    );

    const [loop] = simpleLoops(stretches, { crossings, home: 0, meters: 3_600 });

    const streets = [...loop!.stem, ...loop!.ring, ...loop!.back].map((index) => stretches[index]!.streets[0]!);
    expect(streets.sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(loop!.meters).toBe(800 + 2_800);
  });

  it("goes past a roundabout by its short side, never all the way round it", () => {
    // In at 1 and out at 5, 36 m apart: straight on is run already, all the way round is new.
    const { stretches, crossings } = map(
      [
        [0, 0],
        [500, 0],
        [526, -2],
        [563, 18],
        [526, 38],
        [500, 36],
        [500, 600],
        [0, 600],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 1, { run: true }],
        [5, 6],
        [6, 7],
        [7, 0],
      ],
    );

    const loops = simpleLoops(stretches, { crossings, home: 0, meters: 2_300 });

    expect(loops.length).toBeGreaterThan(0);
    for (const { ring } of loops) expect(ring).toHaveLength(5);
  });

  it("does not make an eight of two loops that only share a crossing", () => {
    // Two squares joined at crossing 0, the start: one or the other, never both.
    const { stretches, crossings } = map(
      [
        [0, 0],
        [400, 0],
        [400, 400],
        [0, 400],
        [-400, 0],
        [-400, -400],
        [0, -400],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 4],
        [4, 5],
        [5, 6],
        [6, 0],
      ],
    );

    const loops = simpleLoops(stretches, { crossings, home: 0, meters: 3_200 });

    expect(loops.length).toBeGreaterThan(0);
    for (const { ring } of loops) expect(ring).toHaveLength(4);
  });

  it("does not pass over itself on a bridge", () => {
    // 1-2 and 3-0 cross without a crossing: the only ring there is runs over itself.
    const { stretches, crossings } = map(
      [
        [0, 0],
        [600, 0],
        [0, 600],
        [600, 600],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
    );
    expect(simpleLoops(stretches, { crossings, home: 0, meters: 3_000 })).toEqual([]);
  });

  it("finds nothing on a street alone", () => {
    const { stretches, crossings } = map(
      [
        [0, 0],
        [0, 500],
      ],
      [[0, 1]],
    );
    expect(simpleLoops(stretches, { crossings, home: 0, meters: 2_000 })).toEqual([]);
  });
});

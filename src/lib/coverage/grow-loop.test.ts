import { describe, expect, it } from "vitest";

import { growLoop, type Stretch } from "./grow-loop";

const BLOCK = 100;

/** Square blocks, `size` a side; crossing (x, y) is `y * (size + 1) + x`. Every street is new unless `isRun`. */
function grid(size: number, isRun: (street: number) => boolean = () => false) {
  const at = (x: number, y: number) => y * (size + 1) + x;
  const stretches: Stretch[] = [];
  let street = 0;
  const add = (from: number, to: number, heading: number) => {
    street++;
    const worth = isRun(street) ? 0 : BLOCK;
    const back = (heading + 180) % 360;
    stretches.push({ from, to, meters: BLOCK, worth, streets: [street], headingOut: heading, headingIn: heading });
    stretches.push({ from: to, to: from, meters: BLOCK, worth, streets: [street], headingOut: back, headingIn: back });
  };
  for (let y = 0; y <= size; y++)
    for (let x = 0; x <= size; x++) {
      if (x < size) add(at(x, y), at(x + 1, y), 90);
      if (y < size) add(at(x, y), at(x, y + 1), 0);
    }
  const through = (...crossings: number[]) =>
    crossings.slice(1).map((to, index) => stretches.findIndex((s) => s.from === crossings[index] && s.to === to));
  return { stretches, crossings: (size + 1) ** 2, at, through };
}

describe("growLoop", () => {
  const { stretches, crossings, at, through } = grid(6);
  const block = through(at(0, 0), at(1, 0), at(1, 1), at(0, 1), at(0, 0));
  const meters = (loop: number[]) => loop.reduce((sum, index) => sum + stretches[index]!.meters, 0);

  it("grows a block into a loop of the length asked, from the same start, without a street run twice", () => {
    const loop = growLoop(stretches, block, { crossings, maxMeters: 3_000 });

    expect(meters(loop)).toBeGreaterThan(2_500);
    expect(meters(loop)).toBeLessThanOrEqual(3_000);
    expect(stretches[loop[0]!]!.from).toBe(at(0, 0));
    expect(stretches[loop.at(-1)!]!.to).toBe(at(0, 0));
    for (const [place, index] of loop.entries())
      if (place > 0) expect(stretches[index]!.from).toBe(stretches[loop[place - 1]!]!.to);
    const streets = loop.flatMap((index) => stretches[index]!.streets);
    expect(new Set(streets).size).toBe(streets.length);
  });

  it("leaves a loop alone when there is nothing new around it", () => {
    const run = grid(6, () => true);
    expect(growLoop(run.stretches, block, { crossings, maxMeters: 3_000 })).toEqual(block);
  });

  it("never turns back over the short crossing of a wide street", () => {
    // Both sides of a boulevard, joined by a 10 m crossing at the far end: up one side and down the other.
    const side = (from: number, to: number, heading: number, street: number, length: number): Stretch[] => [
      { from, to, meters: length, worth: length, streets: [street], headingOut: heading, headingIn: heading },
      {
        from: to,
        to: from,
        meters: length,
        worth: length,
        streets: [street],
        headingOut: (heading + 180) % 360,
        headingIn: (heading + 180) % 360,
      },
    ];
    const boulevard = [
      ...side(0, 1, 90, 1, 10),
      ...side(0, 2, 0, 2, 300),
      ...side(1, 3, 0, 3, 300),
      ...side(2, 3, 90, 4, 10),
      ...side(1, 4, 180, 5, 100),
      ...side(4, 5, 270, 6, 100),
      ...side(5, 0, 0, 7, 100),
    ];
    const start = [0, 8, 10, 12];
    expect(growLoop(boulevard, start, { crossings: 6, maxMeters: 2_000 })).toEqual(start);
  });
});

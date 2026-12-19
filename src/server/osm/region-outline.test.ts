import { describe, expect, it } from "vitest";

import { boxInsideOutline, parsePolyFile } from "./region-outline";

const POLY = `region
1
   0.0E+00   0.0E+00
   1.0E+00   0.0E+00
   1.0E+00   1.0E+00
   0.5E+00   1.0E+00
   0.5E+00   0.45E+00
   0.45E+00  0.45E+00
   0.45E+00  1.0E+00
   0.0E+00   1.0E+00
END
!2
   0.7E+00   0.7E+00
   0.8E+00   0.7E+00
   0.8E+00   0.8E+00
   0.7E+00   0.8E+00
END
END
`;

const box = (west: number, south: number, east: number, north: number) => ({ west, south, east, north });

describe("region outline", () => {
  const outline = parsePolyFile(POLY);

  it("reads every ring of an Osmosis polygon file", () => {
    expect(outline).toHaveLength(2);
    expect(outline[0]).toHaveLength(8);
    expect(outline[1]![0]).toEqual([0.7, 0.7]);
  });

  it("keeps a cell wholly inside the region", () => {
    expect(boxInsideOutline(box(0.1, 0.1, 0.2, 0.2), outline)).toBe(true);
  });

  it("leaves out a cell across the border, in a hole, or with a notch cut into it", () => {
    expect(boxInsideOutline(box(0.9, 0.1, 1.1, 0.2), outline)).toBe(false);
    expect(boxInsideOutline(box(0.72, 0.72, 0.78, 0.78), outline)).toBe(false);
    expect(boxInsideOutline(box(0.65, 0.65, 0.85, 0.85), outline)).toBe(false);
    // All four corners inside, the notch between 0.45 and 0.5 running through it.
    expect(boxInsideOutline(box(0.4, 0.5, 0.6, 0.6), outline)).toBe(false);
  });
});

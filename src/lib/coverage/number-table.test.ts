import { describe, expect, it } from "vitest";

import { NumberTable } from "./number-table";

describe("NumberTable", () => {
  it("answers as a Map does, past its first size and for keys beyond 32 bits", () => {
    const table = new NumberTable();
    const map = new Map<number, number>();
    for (let i = 0; i < 5_000; i++) {
      const key = ((i * 7919) % 3_001) * 2 ** 26 + (i % 17) - 8;
      table.set(key, i);
      map.set(key, i);
    }

    expect([...map].every(([key, value]) => table.get(key) === value)).toBe(true);
    expect(table.get(-1_234_567)).toBeUndefined();
  });

  it("tells a key set to zero from one never set", () => {
    const table = new NumberTable();
    table.set(0, 0);

    expect(table.get(0)).toBe(0);
    expect(table.get(1)).toBeUndefined();
  });
});

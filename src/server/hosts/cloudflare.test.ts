import { afterEach, describe, expect, it } from "vitest";

import { findBinding, findDurableObject } from "./cloudflare";

const context = Symbol.for("__cloudflare-context__");
const scope = globalThis as unknown as Record<symbol, unknown>;
afterEach(() => void delete scope[context]);

describe("findBinding", () => {
  it("finds what is bound to the Worker, and nothing on another host", () => {
    expect(findBinding("CITY_STREETS")).toBeUndefined();

    scope[context] = { env: { CITY_STREETS: "bucket" } };

    expect(findBinding("CITY_STREETS")).toBe("bucket");
    expect(findBinding("OTHER")).toBeUndefined();
  });
});

describe("findDurableObject", () => {
  it("tells one object's requests from another's, and nothing on another host", () => {
    expect(findDurableObject()).toBeUndefined();

    const object = {};
    scope[context] = { ctx: object };

    expect(findDurableObject()).toBe(object);
  });
});

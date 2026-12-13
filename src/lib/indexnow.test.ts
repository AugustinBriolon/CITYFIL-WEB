import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { changedSince, INDEXNOW_KEY, indexNowBody, submitToIndexNow } from "./indexnow";

describe("IndexNow", () => {
  it("is proven by a key file served at the site root", () => {
    expect(readFileSync(`public/${INDEXNOW_KEY}.txt`, "utf8")).toBe(INDEXNOW_KEY);
  });

  it("submits only this site's addresses, with the key and where to check it", () => {
    expect(indexNowBody(["https://cityfil.run/fr/courir/paris", "https://example.org/x"])).toEqual({
      host: "cityfil.run",
      key: INDEXNOW_KEY,
      keyLocation: `https://cityfil.run/${INDEXNOW_KEY}.txt`,
      urlList: ["https://cityfil.run/fr/courir/paris"],
    });
  });

  it("sends nothing when no address is left", async () => {
    const send = vi.fn();
    expect(await submitToIndexNow(["https://example.org/x"], send)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("posts the addresses and reports the status", async () => {
    const send = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    expect(await submitToIndexNow(["https://cityfil.run/fr"], send)).toBe(202);
    expect(JSON.parse(send.mock.calls[0]?.[1].body).urlList).toEqual(["https://cityfil.run/fr"]);
  });

  it("keeps what changed since a given moment", () => {
    const cities = [{ updatedAt: "2026-12-12T02:00:00Z" }, { updatedAt: "2026-12-13T02:00:00Z" }];
    expect(changedSince(cities, new Date("2026-12-12T03:00:00Z"))).toEqual([cities[1]]);
  });
});

import { describe, expect, it, vi } from "vitest";

import { createElevationClient } from "./elevation-client";

const POINTS = [
  [0.0725, 43.233],
  [0.085, 43.24],
];
const answering = (body: unknown, status = 200) => vi.fn(async () => Response.json(body, { status }));

describe("elevation client", () => {
  it("asks every point at once and answers their heights in order", async () => {
    const fetch = answering({ elevations: [309.7, 304.6] });
    await expect(createElevationClient({ fetch }).fetchHeights(POINTS)).resolves.toEqual([309.7, 304.6]);
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ lon: "0.072500|0.085000", lat: "43.233000|43.240000" });
  });

  it.each([
    ["a hole in the height model", answering({ elevations: [309.7, -99999] })],
    ["a missing point", answering({ elevations: [309.7] })],
    ["a refusal", answering({}, 503)],
  ])("fails on %s rather than give a wrong climb", async (_name, fetch) => {
    await expect(createElevationClient({ fetch }).fetchHeights(POINTS)).rejects.toThrow("IGN heights");
  });
});

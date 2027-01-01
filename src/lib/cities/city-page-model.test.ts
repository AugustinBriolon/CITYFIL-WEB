import { describe, expect, it } from "vitest";

import { isCityIndexable, runsToFinish } from "./city-page-model";
import { departmentBySlug, departmentOf } from "./departments";

describe("city page model", () => {
  it("indexes only cities with enough named streets", () => {
    expect(isCityIndexable({ name: "Colombes", streetCount: 19 })).toBe(false);
    expect(isCityIndexable({ name: "Colombes", streetCount: 20 })).toBe(true);
    expect(isCityIndexable({ name: "서교동", streetCount: 400 })).toBe(false);
  });

  it("counts the 10 km runs a city takes, rounded up", () => {
    expect(runsToFinish(1_531_000)).toBe(154);
    expect(runsToFinish(300)).toBe(1);
  });
});

describe("départements", () => {
  it("names a commune's département and finds it back from its slug", () => {
    expect(departmentOf("92025")).toEqual({ code: "92", name: "Hauts-de-Seine", slug: "hauts-de-seine-92" });
    expect(departmentOf("2A004")?.slug).toBe("corse-du-sud-2a");
    expect(departmentOf("97411")?.slug).toBe("la-reunion-974");
    expect(departmentOf(null)).toBeNull();
    expect(departmentBySlug("hauts-de-seine-92")?.code).toBe("92");
    expect(departmentBySlug("la-reunion-974")?.code).toBe("974");
    expect(departmentBySlug("hauts-de-seine-93")).toBeNull();
  });
});

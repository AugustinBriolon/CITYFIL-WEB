import { describe, expect, it, vi } from "vitest";

import { createZoneService } from "./zone-service";

type Dependencies = Parameters<typeof createZoneService>[0];

/** A repository with nothing in it: every list it is asked for is empty. */
const empty = <T>(overrides: Partial<T> = {}) =>
  new Proxy(overrides as object, {
    get: (known, name) => Reflect.get(known, name) ?? (async () => []),
  }) as T;

describe("createZoneService", () => {
  it("answers a city that cannot be cut without neighbourhoods, instead of failing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const service = createZoneService({
      zones: empty<Dependencies["zones"]>({ ensureZones: vi.fn().mockRejectedValue(new Error("cannot be cut")) }),
      users: empty<Dependencies["users"]>({
        listRankingAbsences: async () => ({ optedOut: new Set<string>(), anonymous: new Set<string>() }),
      }),
      conquests: empty<Dependencies["conquests"]>(),
      runnerStats: empty<Dependencies["runnerStats"]>(),
      now: () => new Date("2027-01-01T10:00:00Z"),
    });

    await expect(service.getCityZones("ada", 398021)).resolves.toMatchObject({ zones: [] });
  });
});

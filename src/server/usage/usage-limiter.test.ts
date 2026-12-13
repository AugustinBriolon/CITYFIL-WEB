import { describe, expect, it, vi } from "vitest";

import type { RecordedUse, UsageRepository } from "@/server/repositories/usage-repository";

import { createUsageLimiter, USAGE_LIMITS } from "./usage-limiter";

type Use = { id: number; subjectKey: string; action: string; at: Date };

function createInMemoryUsage(): UsageRepository & { uses: Use[] } {
  const uses: Use[] = [];
  return {
    uses,
    async record(subjectKey, action, at, since): Promise<RecordedUse> {
      const id = uses.length + 1;
      uses.push({ id, subjectKey, action, at });
      const inWindow = uses.filter((use) => use.subjectKey === subjectKey && use.action === action && use.at >= since);
      return { id, count: inWindow.length, oldestAt: inWindow[0]!.at };
    },
    async forget(id) {
      uses.splice(
        uses.findIndex((use) => use.id === id),
        1,
      );
    },
  };
}

function setup(start = new Date("2026-12-10T08:00:00Z")) {
  const clock = { now: start };
  const usage = createInMemoryUsage();
  const report = vi.fn();
  const consume = createUsageLimiter({ usage, now: () => clock.now, report });
  return { clock, usage, report, consume };
}

describe("usage limiter", () => {
  it("lets a runner through up to the cap, then refuses with the wait until the oldest use ages out", async () => {
    const { clock, consume } = setup();
    const { max, windowMs } = USAGE_LIMITS.cityLink;
    for (let use = 0; use < max; use++) expect(await consume("runner", "cityLink")).toEqual({ ok: true });

    clock.now = new Date(clock.now.getTime() + 60_000);

    expect(await consume("runner", "cityLink")).toEqual({ ok: false, retryAfterSeconds: windowMs / 1000 - 60 });
  });

  it("counts each runner and each action apart", async () => {
    const { consume } = setup();
    for (let use = 0; use < USAGE_LIMITS.cityLink.max; use++) await consume("runner", "cityLink");

    expect(await consume("other-runner", "cityLink")).toEqual({ ok: true });
    expect(await consume("runner", "runUpload")).toEqual({ ok: true });
  });

  it("does not let refused retries push the cap further away", async () => {
    const { clock, consume } = setup();
    const { max, windowMs } = USAGE_LIMITS.manualSync;
    for (let use = 0; use < max; use++) await consume("runner", "manualSync");
    for (let retry = 0; retry < 20; retry++) await consume("runner", "manualSync");

    clock.now = new Date(clock.now.getTime() + windowMs + 1);

    expect(await consume("runner", "manualSync")).toEqual({ ok: true });
  });

  it.each(["cityLookup", "cityPlan", "streets"] as const)("refuses %s past its cap and reports it", async (action) => {
    const { consume, report } = setup();
    for (let use = 0; use < USAGE_LIMITS[action].max; use++) await consume("runner", action);
    expect(report).not.toHaveBeenCalled();

    expect(await consume("runner", action)).toEqual({ ok: false, retryAfterSeconds: 3600 });
    expect(report).toHaveBeenCalledWith("Usage cap passed", expect.objectContaining({ action }));
  });

  it("lets runners through when uses cannot be counted", async () => {
    const report = vi.fn();
    const usage: UsageRepository = { record: vi.fn().mockRejectedValue(new Error("database down")), forget: vi.fn() };
    const consume = createUsageLimiter({ usage, now: () => new Date(), report });

    expect(await consume("runner", "runUpload")).toEqual({ ok: true });
    expect(report).toHaveBeenCalledWith("Usage could not be counted", expect.anything());
  });
});

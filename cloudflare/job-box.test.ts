/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from "vitest";

import { createJobBox } from "./job-box.mjs";

type Run = Parameters<typeof createJobBox>[0]["run"];

/** A Durable Object's storage and alarm, with a clock the test moves. */
function harness(run: Run) {
  const kept = new Map<string, unknown>();
  let clock = 1_000;
  let alarm: number | null = null;
  const storage = {
    list: async () => new Map(kept),
    put: async (key: string, value: unknown) => void kept.set(key, structuredClone(value)),
    delete: async (key: string) => kept.delete(key),
    getAlarm: async () => alarm,
    setAlarm: async (at: number) => void (alarm = at),
  };
  const open = () => createJobBox({ storage: storage as never, run, now: () => clock });
  let box = open();
  return {
    kept,
    add: (...paths: string[]) => box.add(paths.map((path) => ({ path }))),
    /** The platform, in short: waits for the alarm and fires it, until none is set. Returns when each one fired. */
    async live(alarms = 50) {
      const fired: number[] = [];
      while (alarm !== null && fired.length < alarms) {
        clock = Math.max(clock, alarm);
        alarm = null;
        fired.push(clock);
        await box.work();
      }
      return fired;
    },
    /** The object is lost while a job runs, and started again by the platform's own retry of the alarm. */
    restart() {
      box = open();
      alarm = clock;
    },
  };
}

describe("createJobBox", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("runs jobs one per alarm, in the order they came", async () => {
    const ran: string[] = [];
    const box = harness(async ({ path }) => void ran.push(path));
    await box.add("/a", "/b");
    await box.add("/c");

    expect(await box.live()).toHaveLength(3);
    expect(ran).toEqual(["/a", "/b", "/c"]);
    expect(box.kept.size).toBe(0);
  });

  it("runs a job again after the wait it asked for, the others meanwhile", async () => {
    const ran: string[] = [];
    const box = harness(async ({ path }, attempt) => {
      ran.push(`${path} ${attempt}`);
      if (path === "/a" && attempt === 1) return { retryAfterMs: 30_000 };
    });
    await box.add("/a", "/b");

    const fired = await box.live();

    expect(ran).toEqual(["/a 1", "/b 1", "/a 2"]);
    expect(fired.at(-1)).toBe(31_000);
    expect(box.kept.size).toBe(0);
  });

  it("gives up a job that fails every time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn<Run>().mockRejectedValue(new Error("no"));
    const box = harness(run);
    await box.add("/a");

    await box.live();

    expect(run).toHaveBeenCalledTimes(6);
    expect(box.kept.size).toBe(0);
  });

  it("keeps a job whose object was lost while running it", async () => {
    let lost = true;
    const ran: number[] = [];
    const box = harness((_job, attempt) => {
      ran.push(attempt);
      return lost ? new Promise(() => {}) : Promise.resolve();
    });
    await box.add("/a");
    void box.live(1);
    await vi.waitFor(() => expect(ran).toEqual([1]));

    lost = false;
    box.restart();
    await box.live();

    expect(ran).toEqual([1, 2]);
    expect(box.kept.size).toBe(0);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const conquest = { previewScore: vi.fn() };
const cached: { keys?: string[]; options?: unknown } = {};

vi.mock("next/cache", () => ({
  unstable_cache: <T>(load: T, keys: string[], options: unknown) => {
    Object.assign(cached, { keys, options });
    return load;
  },
}));
vi.mock("@/server/services", () => ({ getServices: () => ({ conquest }) }));

const { loadScorePreview, SCORE_PREVIEW_REVALIDATE_SECONDS } = await import("./load-score-preview");

const RUNNER = "0b6b1d2e-6a6e-4f37-9a5c-3f1e2d4c5b6a";

describe("loadScorePreview", () => {
  beforeEach(() => conquest.previewScore.mockReset());

  it("reads the score through a cache that expires within minutes", async () => {
    conquest.previewScore.mockResolvedValue({
      areaId: 7,
      cityName: "Colombes",
      runnerName: "Ada",
      rank: 1,
      total: 3,
      share: 0.4,
    });

    await expect(loadScorePreview("7", RUNNER.toUpperCase())).resolves.toMatchObject({ cityName: "Colombes" });
    expect(conquest.previewScore).toHaveBeenCalledWith(RUNNER, 7);
    expect(cached).toEqual({ keys: ["score-preview"], options: { revalidate: SCORE_PREVIEW_REVALIDATE_SECONDS } });
  });

  it("never reaches the database for a malformed link", async () => {
    for (const [area, user] of [
      ["0", RUNNER],
      ["7.5", RUNNER],
      ["abc", RUNNER],
      ["7", "not-a-uuid"],
    ]) {
      await expect(loadScorePreview(area!, user!)).resolves.toBeNull();
    }
    expect(conquest.previewScore).not.toHaveBeenCalled();
  });
});

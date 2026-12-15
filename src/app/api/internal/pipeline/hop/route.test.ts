/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { executePipelineHop } = vi.hoisted(() => ({ executePipelineHop: vi.fn() }));
const AUTH_SECRET = "s".repeat(40);
vi.mock("@/server/env", () => ({ getServerEnv: () => ({ AUTH_SECRET }) }));
vi.mock("@/server/services/city-pipeline", () => ({ executePipelineHop }));

import { sealPipelineHop } from "@/server/pipeline/pipeline-hop";

import { POST } from "./route";

const hop = { kind: "cities" as const, userId: "b6619536-23ed-4515-b295-29de7215f482", hop: 3 };
const deliver = (message: unknown, attempt = 1) =>
  POST(
    new Request("https://app.cityfil.run/api/internal/pipeline/hop", {
      method: "POST",
      body: JSON.stringify(message),
      headers: { "x-job-attempt": String(attempt) },
    }),
  );

describe("POST /api/internal/pipeline/hop", () => {
  beforeEach(() => {
    executePipelineHop.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("runs a hop the application signed", async () => {
    const response = await deliver(sealPipelineHop(AUTH_SECRET, hop, Date.now()));

    expect(response.status).toBe(204);
    expect(executePipelineHop).toHaveBeenCalledWith(hop);
  });

  it("refuses one signed by anyone else, or not at all", async () => {
    expect((await deliver(sealPipelineHop("t".repeat(40), hop, Date.now()))).status).toBe(403);
    expect((await deliver(hop)).status).toBe(403);
    expect((await deliver(null)).status).toBe(403);
    expect(executePipelineHop).not.toHaveBeenCalled();
  });

  it("asks for a failed hop again, later each time, then gives it up", async () => {
    executePipelineHop.mockRejectedValue(new Error("Strava down"));
    const message = sealPipelineHop(AUTH_SECRET, hop, Date.now());

    const first = await deliver(message);
    expect([first.status, first.headers.get("retry-after")]).toEqual([503, "30"]);
    expect((await deliver(message, 2)).headers.get("retry-after")).toBe("60");
    expect((await deliver(message, 5)).status).toBe(204);
  });
});

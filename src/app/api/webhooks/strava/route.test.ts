// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const OUR_SUBSCRIPTION_ID = 281_734;

const handleEvent = vi.hoisted(() => vi.fn<(event: unknown) => Promise<string | null>>().mockResolvedValue(null));
const scheduleCityPipeline = vi.hoisted(() => vi.fn());
const serverEnv = vi.hoisted(() => ({ STRAVA_WEBHOOK_SUBSCRIPTION_ID: undefined as number | undefined }));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  // Outside a request scope `after` throws: run the work at once instead.
  after: (work: () => Promise<void>) => void work(),
}));
vi.mock("@/server/env", () => ({ getServerEnv: () => serverEnv }));
vi.mock("@/server/services/city-pipeline", () => ({ scheduleCityPipeline }));
vi.mock("@/server/services", () => ({ getServices: () => ({ stravaWebhook: { handleEvent } }) }));

import { POST } from "./route";

function activityEvent(subscriptionId: number) {
  return new NextRequest("https://cityfil.test/api/webhooks/strava", {
    method: "POST",
    body: JSON.stringify({
      object_type: "activity",
      object_id: 1001,
      aspect_type: "create",
      owner_id: 42,
      subscription_id: subscriptionId,
      event_time: 1_758_000_000,
    }),
  });
}

describe("POST /api/webhooks/strava", () => {
  beforeEach(() => {
    handleEvent.mockClear();
    scheduleCityPipeline.mockClear();
    serverEnv.STRAVA_WEBHOOK_SUBSCRIPTION_ID = OUR_SUBSCRIPTION_ID;
  });

  it("processes an event of our subscription", async () => {
    const response = await POST(activityEvent(OUR_SUBSCRIPTION_ID));

    expect(response.status).toBe(200);
    expect(handleEvent).toHaveBeenCalledTimes(1);
  });

  it("looks for the cities a new run opens, and only then", async () => {
    await POST(activityEvent(OUR_SUBSCRIPTION_ID));
    await vi.waitFor(() => expect(handleEvent).toHaveBeenCalledTimes(1));
    expect(scheduleCityPipeline).not.toHaveBeenCalled();

    handleEvent.mockResolvedValueOnce("ada");
    await POST(activityEvent(OUR_SUBSCRIPTION_ID));
    await vi.waitFor(() => expect(scheduleCityPipeline).toHaveBeenCalledExactlyOnceWith("ada"));
  });

  it("drops a forged event before it costs a Strava call, with the answer a real one gets", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const response = await POST(activityEvent(999_999_999));

    expect(response.status).toBe(200);
    expect(handleEvent).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Dropped a Strava webhook event of subscription", 999_999_999);
  });

  it("processes every event while no subscription id is configured", async () => {
    serverEnv.STRAVA_WEBHOOK_SUBSCRIPTION_ID = undefined;

    await POST(activityEvent(999_999_999));

    expect(handleEvent).toHaveBeenCalledTimes(1);
  });

  it("refuses a body that is not an event", async () => {
    const request = new NextRequest("https://cityfil.test/api/webhooks/strava", { method: "POST", body: "{}" });

    expect((await POST(request)).status).toBe(400);
  });
});

/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { toContainer } from "./to-container.mjs";

describe("toContainer", () => {
  it("replaces the address headers a visitor can forge", () => {
    const sent = toContainer(
      new Request("https://app.cityfil.run/login?a=1", {
        headers: {
          "cf-connecting-ip": "203.0.113.7",
          "x-forwarded-for": "198.51.100.1",
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "http",
          "x-real-ip": "198.51.100.1",
          cookie: "session=1",
        },
      }),
    );

    expect(sent.url).toBe("http://app.cityfil.run/login?a=1");
    expect(Object.fromEntries(sent.headers)).toMatchObject({
      "x-forwarded-for": "203.0.113.7",
      "x-forwarded-host": "app.cityfil.run",
      "x-forwarded-proto": "https",
      cookie: "session=1",
    });
    expect(sent.headers.has("x-real-ip")).toBe(false);
  });

  it("keeps the method and the body", async () => {
    const sent = toContainer(new Request("https://cityfil.run/api/webhooks/strava", { method: "POST", body: "{}" }));

    expect(sent.method).toBe("POST");
    expect(await sent.text()).toBe("{}");
  });
});

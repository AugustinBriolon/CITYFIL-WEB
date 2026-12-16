/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { markTestAnswer, mayPlanRoute, toApplication, turnAwayCrawlers } from "./requests.mjs";

describe("mayPlanRoute", () => {
  const asked = (path: string, method = "GET") =>
    mayPlanRoute(new Request(`https://app.cityfil.run${path}`, { method }));

  it.each([
    "/api/mobile/cities/plan?areaId=7444&distanceKm=10",
    "/api/mobile/cities/7444/finish",
    "/fr/courir/paris/parcours-10-km",
    "/fr/courir/paris/parcours-10-km/trace.gpx",
    "/fr/courir/paris/parcours-10-km/trace.svg",
  ])("sends %s to the planner", (path) => expect(asked(path)).toBe(true));

  it("sends the plan page's action there, not the page itself", () => {
    expect(asked("/plan", "POST")).toBe(true);
    expect(asked("/plan")).toBe(false);
  });

  it.each([
    "/",
    "/fr/courir",
    "/fr/courir/paris",
    "/fr/courir/paris/carte.svg",
    "/fr/courir/departement/paris-75",
    "/api/mobile/cities/7444/board",
    "/api/mobile/me",
  ])("keeps %s with the site", (path) => expect(asked(path)).toBe(false));
});

describe("toApplication", () => {
  it("replaces the address headers a visitor can forge", () => {
    const sent = toApplication(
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

    expect(sent.url).toBe("https://app.cityfil.run/login?a=1");
    expect(Object.fromEntries(sent.headers)).toMatchObject({
      "x-forwarded-for": "203.0.113.7",
      "x-forwarded-host": "app.cityfil.run",
      "x-forwarded-proto": "https",
      cookie: "session=1",
    });
    expect(sent.headers.has("x-real-ip")).toBe(false);
  });

  it("keeps the method and the body", async () => {
    const sent = toApplication(new Request("https://cityfil.run/api/webhooks/strava", { method: "POST", body: "{}" }));

    expect(sent.method).toBe("POST");
    expect(await sent.text()).toBe("{}");
  });
});

describe("test names", () => {
  const on = (url: string) => new Request(url);

  it("tell every crawler to keep out, without reaching the application", async () => {
    const answer = turnAwayCrawlers(on("https://test.app.cityfil.run/robots.txt"));

    expect(await answer?.text()).toBe("User-agent: *\nDisallow: /\n");
    expect(turnAwayCrawlers(on("https://test.app.cityfil.run/fr/courir/paris"))).toBeNull();
  });

  it("mark every answer as not to be indexed", () => {
    const marked = markTestAnswer(on("https://cityfil.stremiotv-home.workers.dev/"), new Response("page"));

    expect(marked.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("leave the product's own names alone", () => {
    const page = new Response("page");

    expect(turnAwayCrawlers(on("https://cityfil.run/robots.txt"))).toBeNull();
    expect(markTestAnswer(on("https://app.cityfil.run/login"), page)).toBe(page);
  });
});

/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { mayPlanRoute, planningRank, toApplication, toHttps, toVisitor, turnAwayCrawlers } from "./requests.mjs";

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
    const marked = toVisitor(on("https://cityfil.stremiotv-home.workers.dev/"), new Response("page"));

    expect(marked.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("leave the product's own names alone", () => {
    const answer = toVisitor(on("https://app.cityfil.run/login"), new Response("page"));

    expect(turnAwayCrawlers(on("https://cityfil.run/robots.txt"))).toBeNull();
    expect(answer.headers.has("x-robots-tag")).toBe(false);
  });
});

describe("toHttps", () => {
  it("sends a visitor without encryption to the same address with it", () => {
    const answer = toHttps(new Request("http://cityfil.run/fr/courir?a=1"));

    expect([answer?.status, answer?.headers.get("location")]).toEqual([308, "https://cityfil.run/fr/courir?a=1"]);
    expect(toHttps(new Request("https://cityfil.run/"))).toBeNull();
  });
});

describe("toVisitor", () => {
  const cacheOf = (value: string) =>
    toVisitor(
      new Request("https://cityfil.run/"),
      new Response("page", { status: 203, headers: { "cache-control": value } }),
    );

  it("keeps the application's cache times from browsers, and leaves the others alone", () => {
    expect(cacheOf("s-maxage=31536000").headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(cacheOf("no-store").headers.get("cache-control")).toBe("no-store");
    expect(cacheOf("no-store").status).toBe(203);
  });
});

describe("planningRank", () => {
  const rank = (path: string) => planningRank(new Request(`https://app.cityfil.run${path}`));

  it("puts the plan a runner waits for before the estimate, and both before public pages", () => {
    const [plan, estimate, page] = [
      rank("/api/mobile/cities/plan?areaId=7444&distanceKm=10"),
      rank("/api/mobile/cities/7444/finish?loop=1"),
      rank("/fr/courir/paris/parcours-10-km/trace.svg"),
    ];
    expect(plan).toBe(rank("/plan"));
    expect(plan).toBeLessThan(estimate);
    expect(estimate).toBeLessThan(page);
  });
});

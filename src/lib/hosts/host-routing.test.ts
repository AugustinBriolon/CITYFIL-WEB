import { describe, expect, it } from "vitest";

import { appUrl, hostRedirect } from "./host-routing";

const APP = "app.cityfil.run";
const go = (url: string) => hostRedirect(new URL(url), APP)?.toString() ?? null;

describe("appUrl", () => {
  it("points straight at the app host once it is set, and stays relative otherwise", () => {
    expect(appUrl("/login", APP)).toBe("https://app.cityfil.run/login");
    expect(appUrl("/login", undefined)).toBe("/login");
  });
});

describe("hostRedirect", () => {
  it("changes nothing until the app host is configured", () => {
    expect(hostRedirect(new URL("https://cityfil.run/globe"), undefined)).toBeNull();
    expect(hostRedirect(new URL("https://cityfil.run/globe"), "cityfil.run")).toBeNull();
  });

  it("keeps the landing host's own pages", () => {
    for (const path of [
      "/",
      "/fr",
      "/privacy",
      "/support",
      "/compare",
      "/citystrides-alternatives",
      "/press",
      "/run-every-street",
      "/invite/abc",
      "/share/1/2",
      "/opengraph-image",
    ]) {
      expect(go(`https://cityfil.run${path}`)).toBeNull();
    }
  });

  it("sends the app's pages on the landing host to the landing", () => {
    expect(go("https://cityfil.run/globe")).toBe("https://cityfil.run/");
    expect(go("https://www.cityfil.run/login")).toBe("https://www.cityfil.run/");
  });

  it("lets an unknown address on the landing host through, to be answered 404", () => {
    expect(go("https://cityfil.run/nope?x=1")).toBeNull();
  });

  it("keeps the app host's own pages", () => {
    for (const path of ["/login", "/globe", "/plan", "/account", "/admin/login"]) {
      expect(go(`https://app.cityfil.run${path}`)).toBeNull();
    }
  });

  it("opens the globe for anything else on the app host, and site pages it links to on the site", () => {
    expect(go("https://app.cityfil.run/")).toBe("https://app.cityfil.run/globe");
    expect(go("https://app.cityfil.run/fr")).toBe("https://app.cityfil.run/globe");
    expect(go("https://app.cityfil.run/planet")).toBe("https://app.cityfil.run/globe");
    expect(go("https://app.cityfil.run/privacy")).toBe("https://cityfil.run/privacy");
  });

  it("leaves previews and local development alone", () => {
    expect(go("https://test.app.cityfil.run/nope")).toBeNull();
    expect(go("http://localhost:3000/nope")).toBeNull();
  });
});

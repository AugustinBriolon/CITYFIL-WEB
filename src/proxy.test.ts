/** @vitest-environment node */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { proxy } from "./proxy";

/** What the server sees in a container: its own address in the URL, the visitor's in the headers. */
const visit = (host: string, path: string) =>
  proxy(new NextRequest(`http://localhost:8080${path}`, { headers: { host, "x-forwarded-proto": "https" } }));

describe("proxy in a container", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("splits the site from the web app by the visitor's host", () => {
    vi.stubEnv("APP_HOST", "app.cityfil.run");

    expect(visit("app.cityfil.run", "/fr/courir").headers.get("location")).toBe("https://app.cityfil.run/globe");
    expect(visit("cityfil.run", "/globe").headers.get("location")).toBe("https://cityfil.run/");
    expect(visit("cityfil.run", "/fr/courir").headers.get("location")).toBeNull();
  });
});

/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { visitorUrl } from "./visitor-url";

const inContainer = (path: string, headers: Record<string, string>) =>
  visitorUrl(new Request(`http://localhost:8080${path}`, { headers })).href;

describe("visitorUrl", () => {
  it("names the visitor's host and protocol, not the container's", () => {
    expect(inContainer("/globe?a=1", { host: "app.cityfil.run", "x-forwarded-proto": "https" })).toBe(
      "https://app.cityfil.run/globe?a=1",
    );
  });

  it("keeps the port of a local address", () => {
    expect(inContainer("/globe", { host: "192.168.1.10:3000" })).toBe("http://192.168.1.10:3000/globe");
  });

  it("never reads a host out of the path", () => {
    expect(inContainer("//evil.example/x", { host: "cityfil.run", "x-forwarded-proto": "https" })).toBe(
      "https://cityfil.run//evil.example/x",
    );
  });

  it("keeps the request's own address without a host header", () => {
    expect(inContainer("/globe", {})).toBe("http://localhost:8080/globe");
  });
});

import { describe, expect, it } from "vitest";

import { MAX_STORE_TAP_BYTES, readStoreTap } from "./store-tap";

describe("readStoreTap", () => {
  it("reads a page and a language from the closed lists", () => {
    expect(readStoreTap('{"source":"blog","locale":"fr"}')).toEqual({ source: "blog", locale: "fr" });
  });

  it("drops fields it does not know", () => {
    expect(readStoreTap('{"source":"blog","locale":"fr","who":"someone"}')).toEqual({ source: "blog", locale: "fr" });
  });

  it.each([
    ["an unknown page", '{"source":"<script>","locale":"fr"}'],
    ["an unknown language", '{"source":"blog","locale":"de"}'],
    ["a missing language", '{"source":"blog"}'],
    ["text that is not JSON", "source=blog"],
    ["an empty body", ""],
    [
      "a body too long to be a tap",
      JSON.stringify({ source: "blog", locale: "fr", pad: "x".repeat(MAX_STORE_TAP_BYTES) }),
    ],
  ])("refuses %s", (_case, text) => {
    expect(readStoreTap(text)).toBeNull();
  });
});

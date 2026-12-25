import { describe, expect, it } from "vitest";

import { comparisonCopy } from "./comparison";
import { comparisonJsonLd } from "./comparison-json-ld";

describe("comparisonJsonLd", () => {
  it("describes each language's page at its own address, dated by its sources", () => {
    expect(comparisonJsonLd("fr")).toMatchObject({
      "@type": "Article",
      headline: comparisonCopy.fr.title,
      inLanguage: "fr",
      url: "https://cityfil.run/fr/compare",
      dateModified: "2026-12-25",
    });
    expect(comparisonJsonLd("en").url).toBe("https://cityfil.run/compare");
  });

  it("names the six apps the article is about", () => {
    expect(comparisonJsonLd("en").about.map(({ name }) => name)).toEqual([
      "Cityfil",
      "CityStrides",
      "Wandrer",
      "MyRunMap",
      "StreetFerret",
      "Run Your City",
    ]);
  });
});

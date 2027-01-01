import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FOUNDER_QUOTE } from "@/components/brand/founder-quote";
import { CITY_FIGURES, cityFiguresDate } from "@/lib/city-figures";

import robots from "./robots";
import { GET } from "./sitemap-index.xml/route";
import sitemap from "./sitemap";

describe("crawler files", () => {
  it("opens the public pages and keeps signed-in pages and the API out", () => {
    const { rules, sitemap: sitemapUrl } = robots();
    const groups = [rules].flat();
    expect(groups.map(({ userAgent }) => userAgent)).toEqual([
      "*",
      expect.arrayContaining(["OAI-SearchBot", "Claude-SearchBot"]),
      expect.arrayContaining(["GPTBot", "ClaudeBot"]),
    ]);
    for (const group of groups) {
      expect(group.allow).toBe("/");
      expect(group.disallow).toEqual(expect.arrayContaining(["/api/", "/admin", "/account", "/globe"]));
    }
    expect(sitemapUrl).toBe("https://cityfil.run/sitemap-index.xml");
  });

  it("keeps training crawlers off the suggested loops, and only them", () => {
    const [everyone, answerEngines, training] = [robots().rules].flat();
    expect(training?.disallow).toContain("/fr/courir/*/parcours-");
    expect(everyone?.disallow).not.toContain("/fr/courir/*/parcours-");
    expect(answerEngines?.disallow).not.toContain("/fr/courir/*/parcours-");
    expect(answerEngines?.userAgent).not.toContain("ClaudeBot");
  });

  it("lists the public pages, both languages of the home page linked to each other", async () => {
    const entries = await sitemap();
    const urls = entries.map(({ url }) => url);
    expect(urls.filter((url) => !url.includes("/fr/blog/"))).toEqual([
      "https://cityfil.run",
      "https://cityfil.run/fr",
      "https://cityfil.run/run-every-street",
      "https://cityfil.run/fr/courir-toutes-les-rues",
      "https://cityfil.run/compare",
      "https://cityfil.run/fr/compare",
      "https://cityfil.run/citystrides-alternatives",
      "https://cityfil.run/fr/alternatives-citystrides",
      "https://cityfil.run/support",
      "https://cityfil.run/privacy",
      "https://cityfil.run/fr/courir",
      "https://cityfil.run/fr/courir/classement",
      "https://cityfil.run/fr/generateur-parcours",
      "https://cityfil.run/fr/blog",
      "https://cityfil.run/press",
      "https://cityfil.run/fr/presse",
    ]);
    expect(urls).toContain("https://cityfil.run/fr/blog/combien-de-temps-pour-courir-toutes-les-rues-de-paris");
    expect(entries[1]?.alternates?.languages).toEqual({
      en: "https://cityfil.run",
      fr: "https://cityfil.run/fr",
      "x-default": "https://cityfil.run",
    });
  });

  it("indexes every sitemap from one address", async () => {
    const xml = await GET().text();
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain("<loc>https://cityfil.run/sitemap.xml</loc>");
    for (const family of ["villes", "departements", "parcours-5-km", "parcours-10-km", "parcours-15-km"])
      expect(xml).toContain(`<loc>https://cityfil.run/fr/courir/sitemap/${family}.xml</loc>`);
  });

  it("quotes the founder in llms.txt word for word", () => {
    // llms.txt is a static file: this catches the quote drifting from the one the pages show.
    expect(readFileSync("public/llms.txt", "utf8")).toContain(`"${FOUNDER_QUOTE.en.text}"`);
  });

  it("states one city count and date in the off-site drafts too, the one of the pages", () => {
    const drafts = readFileSync("docs/marketing/aeo-off-site.md", "utf8").replace(/\s+/g, " ");
    const claims = [...drafts.matchAll(/(\d+) cities (?:were mapped )?by (\d+ \w+ \d{4})/g)];
    expect(claims.length).toBeGreaterThan(0);
    for (const [, count, date] of claims)
      expect([Number(count), date]).toEqual([CITY_FIGURES.importedCities, cityFiguresDate("en")]);
  });

  it("gives llms.txt the same city count and date as the pages", () => {
    expect(readFileSync("public/llms.txt", "utf8")).toContain(
      `${CITY_FIGURES.importedCities} cities were mapped by ${cityFiguresDate("en")}`,
    );
  });
});

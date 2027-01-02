import { describe, expect, it, vi } from "vitest";

const city = (slug: string, indexable: boolean, placesReadAt?: string) => ({
  slug,
  indexable,
  placesReadAt,
  updatedAt: "2026-12-09T09:00:00.000Z",
  department: { code: "92", name: "Hauts-de-Seine", slug: "hauts-de-seine-92" },
});

const elsewhere = { ...city("gueret", true), department: { code: "23", name: "Creuse", slug: "creuse-23" } };

vi.mock("@/server/cities/public-city-pages", () => ({
  listCityPages: async () => [
    city("colombes", true),
    city("nanterre", true, "2027-01-02T10:00:00.000Z"),
    city("puteaux", true),
    city("hameau", false),
    elsewhere,
  ],
}));

const { default: citySitemap, generateSitemaps } = await import("./sitemap");
const family = (id: string) => citySitemap({ id: Promise.resolve(id) });

describe("city sitemaps", () => {
  it("has one sitemap per page family", () => {
    expect(generateSitemaps().map(({ id }) => id)).toEqual([
      "villes",
      "departements",
      "parcours-5-km",
      "parcours-10-km",
      "parcours-15-km",
    ]);
  });

  it("lists indexable cities, dated by their streets or their parks, whichever changed last", async () => {
    expect((await family("villes")).slice(0, 2)).toEqual([
      { url: "https://cityfil.run/fr/courir/colombes", lastModified: "2026-12-09T09:00:00.000Z" },
      { url: "https://cityfil.run/fr/courir/nanterre", lastModified: "2027-01-02T10:00:00.000Z" },
    ]);
  });

  it("lists one distance of loops, dated by their city or the day loop pages were enriched", async () => {
    const loops = await family("parcours-10-km");
    expect(loops).toHaveLength(4);
    expect(loops[0]).toEqual({
      url: "https://cityfil.run/fr/courir/colombes/parcours-10-km",
      lastModified: "2027-01-02T00:00:00.000Z",
    });
  });

  it("lists each département once from three cities on, as its page is indexed, and nothing for an unknown family", async () => {
    expect(await family("departements")).toEqual([
      { url: "https://cityfil.run/fr/courir/departement/hauts-de-seine-92" },
    ]);
    expect(await family("parcours-7-km")).toEqual([]);
  });
});

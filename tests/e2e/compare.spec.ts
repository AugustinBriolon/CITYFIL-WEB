import { expect, test } from "@playwright/test";

test.describe("comparison page", () => {
  test("sets Cityfil beside the other every-street apps, limits and sources included", async ({ page }) => {
    await page.goto("/compare");

    await expect(page).toHaveTitle("Cityfil vs CityStrides, Wandrer, MyRunMap and more · Cityfil");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Cityfil vs CityStrides, Wandrer, MyRunMap, StreetFerret and Run Your City",
    );
    const table = page.getByRole("table");
    for (const app of ["Cityfil", "CityStrides", "Wandrer", "MyRunMap", "StreetFerret", "Run Your City"])
      await expect(table.getByRole("columnheader", { name: app, exact: true })).toBeVisible();
    await expect(
      table
        .getByRole("row", { name: /^Price/ })
        .getByRole("cell")
        .first(),
    ).toHaveText("Free");
    await expect(page.getByRole("heading", { level: 2, name: "What Cityfil does not do" })).toBeVisible();
    await expect(page.getByText("There is no Android app.", { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: "CityStrides pricing" })).toHaveAttribute(
      "href",
      "https://citystrides.com/pricing",
    );
  });

  test("describes itself to crawlers as an article about the six apps", async ({ page }) => {
    await page.goto("/compare");

    const jsonLd = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
    expect(jsonLd).toMatchObject({ "@type": "Article", url: "https://cityfil.run/compare", inLanguage: "en" });
    expect(jsonLd.about).toHaveLength(6);
    await expect(page.locator('link[rel="alternate"][hreflang="fr"]')).toHaveAttribute(
      "href",
      "https://cityfil.run/fr/compare",
    );
  });

  test("reads in French, and each language leads to the other", async ({ page }) => {
    await page.goto("/fr/compare");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Cityfil, CityStrides, Wandrer, MyRunMap, StreetFerret ou Run Your City ?",
    );
    await expect(page.locator("main").locator("xpath=ancestor::*[@lang][1]")).toHaveAttribute("lang", "fr");
    await expect(page.getByRole("heading", { level: 2, name: "Ce que Cityfil ne fait pas" })).toBeVisible();

    await page.getByRole("link", { name: "Read in English" }).click();
    await expect(page).toHaveURL(/\/compare$/);
    await expect(page.getByRole("link", { name: "Lire en français" })).toHaveAttribute("href", "/fr/compare");
  });

  test("is reached from the home page footer, in the visitor's language", async ({ page }) => {
    await page.goto("/fr");
    await page.getByRole("contentinfo").getByRole("link", { name: "Comparatif" }).click();
    await expect(page).toHaveURL(/\/fr\/compare$/);

    await page.goto("/");
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Compare" })).toHaveAttribute(
      "href",
      "/compare",
    );
  });

  test("is listed for crawlers in both languages", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://cityfil.run/compare</loc>");
    expect(sitemap).toContain("<loc>https://cityfil.run/fr/compare</loc>");
    expect(await (await request.get("/llms.txt")).text()).toContain("https://cityfil.run/compare");
  });
});

test.describe("CityStrides alternatives page", () => {
  test("is reached from the comparison, and each language leads to the other", async ({ page }) => {
    await page.goto("/compare");
    await page.getByRole("link", { name: /CityStrides alternative/ }).click();
    await expect(page).toHaveURL(/\/citystrides-alternatives$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("CityStrides alternatives: which one fits you");
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(6);

    await page.getByRole("link", { name: "Lire en français" }).click();
    await expect(page).toHaveURL(/\/fr\/alternatives-citystrides$/);
    await expect(page.locator("main").locator("xpath=ancestor::*[@lang][1]")).toHaveAttribute("lang", "fr");
  });

  test("is listed for crawlers in both languages", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const llms = await (await request.get("/llms.txt")).text();
    for (const url of [
      "https://cityfil.run/citystrides-alternatives",
      "https://cityfil.run/fr/alternatives-citystrides",
    ]) {
      expect(sitemap).toContain(`<loc>${url}</loc>`);
      expect(llms).toContain(url);
    }
  });
});

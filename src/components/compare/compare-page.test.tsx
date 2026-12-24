import { render, screen, within } from "@testing-library/react";
import { FOUNDER_QUOTE } from "@/components/brand/founder-quote";
import { describe, expect, it } from "vitest";

import type { LandingLocale } from "@/components/landing/landing-copy";

import { ComparePage } from "./compare-page";
import { comparisonJsonLd } from "./comparison-json-ld";
import { COMPARED_APPS, comparisonCopy, comparisonSources } from "./comparison";

const locales: LandingLocale[] = ["en", "fr"];

describe("ComparePage", () => {
  it.each(locales)("compares every app on every fact, in one table (%s)", (locale) => {
    render(<ComparePage locale={locale} />);
    const table = screen.getByRole("table");
    for (const app of COMPARED_APPS) expect(within(table).getByRole("columnheader", { name: app })).toBeVisible();
    for (const row of comparisonCopy[locale].rows) {
      const cells = within(within(table).getByRole("rowheader", { name: row.label }).closest("tr")!).getAllByRole(
        "cell",
      );
      expect(cells.map((cell) => cell.textContent)).toEqual([...row.values]);
    }
  });

  it("states how Cityfil counts a street with the real coverage rules", () => {
    render(<ComparePage locale="en" />);
    expect(screen.getByText(/pieces of 50 m at most; a piece counts once 85% of it lies within 20 m/)).toBeVisible();
  });

  it.each(locales)("says what Cityfil does not do, and where each claim about the others comes from (%s)", (locale) => {
    render(<ComparePage locale={locale} />);
    for (const limit of comparisonCopy[locale].limits) expect(screen.getByText(limit)).toBeVisible();
    for (const { label, href } of comparisonSources(locale))
      expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  it("dates the sources in the page's language and links to the other language", () => {
    render(<ComparePage locale="fr" />);
    expect(screen.getByText("24 décembre 2026")).toHaveAttribute("datetime", "2026-12-24");
    expect(screen.getByRole("link", { name: "Read in English" })).toHaveAttribute("href", "/compare");
    expect(screen.getByRole("link", { name: /Accueil/ })).toHaveAttribute("href", "/fr");
  });

  it.each(locales)("quotes the founder by name (%s)", (locale) => {
    render(<ComparePage locale={locale} />);
    const figure = screen.getByRole("figure");
    expect(figure).toHaveTextContent(FOUNDER_QUOTE[locale].text);
    expect(figure).toHaveTextContent(FOUNDER_QUOTE[locale].author);
  });
});

describe("ComparePage structured data", () => {
  it.each(locales)("carries the article's description for crawlers (%s)", (locale) => {
    const { container } = render(<ComparePage locale={locale} />);
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script?.textContent ?? "")).toEqual(comparisonJsonLd(locale));
  });
});

describe("comparison copy", () => {
  it("tells the same comparison in both languages, row for row", () => {
    const { en, fr } = comparisonCopy;
    expect(fr.rows).toHaveLength(en.rows.length);
    expect(fr.limits).toHaveLength(en.limits.length);
    expect(fr.picks.map(({ app }) => app)).toEqual(en.picks.map(({ app }) => app));
  });
});

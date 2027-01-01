import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { LandingLocale } from "@/components/landing/landing-copy";

import { guideCopy } from "./guide-copy";
import { guideJsonLd } from "./guide-json-ld";
import { GuidePage } from "./guide-page";

const locales: LandingLocale[] = ["en", "fr"];

describe("GuidePage", () => {
  it.each(locales)("walks through every step in order (%s)", (locale) => {
    render(<GuidePage locale={locale} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(guideCopy[locale].title);
    const steps = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(steps).toEqual(guideCopy[locale].steps.map(({ name }) => name));
  });

  it("states the real coverage rules and a dated estimate for Paris", () => {
    render(<GuidePage locale="en" />);
    expect(
      screen.getByText(/pieces of 50 m at most, and a piece counts once 85% of it lies within 20 m/),
    ).toBeVisible();
    expect(screen.getByText(/1,531 km of streets in Paris \(25 December 2026\)\. At 30 km a week/)).toBeVisible();
    expect(screen.getByText(/about 51 weeks/)).toBeVisible();
  });

  it.each(locales)("answers how to plan a run through streets not run yet (%s)", (locale) => {
    render(<GuidePage locale={locale} />);
    expect(screen.getByRole("heading", { level: 2, name: guideCopy[locale].planTitle })).toBeVisible();
    for (const paragraph of guideCopy[locale].plan) expect(screen.getByText(paragraph)).toBeVisible();
  });

  it.each(locales)("links the other tools, the comparison and the other language (%s)", (locale) => {
    const copy = guideCopy[locale];
    render(<GuidePage locale={locale} />);
    for (const tool of copy.tools)
      expect(screen.getByRole("link", { name: tool.name })).toHaveAttribute("href", tool.href);
    expect(screen.getByRole("link", { name: copy.compare.label })).toHaveAttribute("href", copy.compare.href);
    expect(screen.getByRole("link", { name: copy.other.label })).toHaveAttribute("href", copy.other.href);
  });

  it.each(locales)("gives crawlers the same steps as a HowTo (%s)", (locale) => {
    const { container } = render(<GuidePage locale={locale} />);
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script?.textContent ?? "")).toEqual(guideJsonLd(locale));
  });
});

describe("guideJsonLd", () => {
  it("numbers the steps and points at the page's own address", () => {
    const howTo = guideJsonLd("fr");
    expect(howTo).toMatchObject({
      "@type": "HowTo",
      inLanguage: "fr",
      url: "https://cityfil.run/fr/courir-toutes-les-rues",
    });
    expect(howTo.step.map(({ position }) => position)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("guide copy", () => {
  it("says in both languages how streets inside a Strava privacy zone count (ADR 0115)", () => {
    expect(guideCopy.en.steps[1]?.text).toContain("those streets count only from a run recorded in Cityfil");
    expect(guideCopy.fr.steps[1]?.text).toContain("ces rues ne comptent qu'avec une course enregistrée dans Cityfil");
  });

  it("tells the same method in both languages", () => {
    expect(guideCopy.fr.steps).toHaveLength(guideCopy.en.steps.length);
    expect(guideCopy.fr.tools.map(({ href }) => href)).toEqual(guideCopy.en.tools.map(({ href }) => href));
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { LandingLocale } from "@/components/landing/landing-copy";
import { SITE_URL } from "@/lib/site-url";

import { alternativesCopy, alternativesJsonLd, alternativesSources } from "./alternatives";
import { AlternativesPage } from "./alternatives-page";
import { COMPARISON_CHECKED_ON } from "./comparison";

const locales: LandingLocale[] = ["en", "fr"];
/** French copy holds no-break spaces, which a match would otherwise fold. */
const asWritten = { normalizer: (text: string) => text };

describe("AlternativesPage", () => {
  it.each(locales)("answers first, then names each app with who it is for (%s)", (locale) => {
    const copy = alternativesCopy[locale];
    render(<AlternativesPage locale={locale} />);
    expect(screen.getByText(copy.intro, asWritten)).toBeVisible();
    const names = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(names).toEqual(copy.alternatives.map(({ name, pick }) => `${name} ${pick}`));
  });

  it.each(locales)("dates its claims, links their sources and says when to stay with CityStrides (%s)", (locale) => {
    const copy = alternativesCopy[locale];
    const { container } = render(<AlternativesPage locale={locale} />);
    expect(container.querySelector("time")).toHaveAttribute("datetime", COMPARISON_CHECKED_ON);
    for (const { label, href } of alternativesSources(locale))
      expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(screen.getByText(copy.stay, asWritten)).toBeVisible();
    expect(screen.getByRole("link", { name: copy.compare.label })).toHaveAttribute("href", copy.compare.href);
  });

  it("says Cityfil's own limits, whatever the language", () => {
    expect(alternativesCopy.en.alternatives[0]?.text).toMatch(
      /on the web a Strava account is required.*no Android app/,
    );
    expect(alternativesCopy.fr.alternatives[0]?.text).toMatch(
      /sur le web, un compte Strava est obligatoire.*pas d'app Android/,
    );
  });

  it.each(locales)("gives crawlers the same list (%s)", (locale) => {
    const { container } = render(<AlternativesPage locale={locale} />);
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script?.textContent ?? "")).toEqual(alternativesJsonLd(locale, SITE_URL, COMPARISON_CHECKED_ON));
  });

  it("recommends the same apps in the same order in both languages", () => {
    const names = (locale: LandingLocale) => alternativesCopy[locale].alternatives.map(({ name }) => name);
    expect(names("fr")).toEqual(names("en"));
  });
});

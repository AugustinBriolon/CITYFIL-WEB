import { render, screen } from "@testing-library/react";
import { FOUNDER_QUOTE } from "@/components/brand/founder-quote";
import { describe, expect, it, vi } from "vitest";

import { landingCopy, type LandingLocale } from "./landing-copy";
import { landingJsonLd } from "./landing-json-ld";
import { LandingPage } from "./landing-page";

// The page must be complete with no animation at all: its motion is left out here on purpose.
vi.mock("./use-landing-motion", () => ({ useLandingMotion: () => {} }));

const locales: LandingLocale[] = ["en", "fr"];

describe("LandingPage", () => {
  it.each(locales)("tells the whole story, titles and answers without any motion (%s)", (locale) => {
    const copy = landingCopy[locale];
    render(<LandingPage locale={locale} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(copy.hero.title);
    for (const scene of copy.scenes) {
      expect(screen.getByRole("heading", { level: 2, name: scene.title })).toBeVisible();
      // Exact text: French binds signs and units with no-break spaces, which the default matcher would collapse.
      expect(
        screen.getByText((_, element) => element?.tagName === "P" && element.textContent === scene.body),
      ).toBeVisible();
    }
    for (const title of copy.titles.items)
      expect(screen.getByRole("heading", { level: 3, name: title.name })).toBeVisible();
    for (const answer of copy.answers.items) expect(screen.getByText(answer.question)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: copy.hero.mapAlt })).toBeInTheDocument();
  });

  it.each(locales)("labels its podium as an example and claims no crowd it does not have (%s)", (locale) => {
    const { container } = render(<LandingPage locale={locale} />);
    expect(screen.getByText(locale === "fr" ? "Exemple" : "Example")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d+\s+(runners|coureurs)/);
  });

  it.each(locales)("says plainly what Cityfil is, to readers and to crawlers (%s)", (locale) => {
    const { container } = render(<LandingPage locale={locale} />);
    expect(screen.getByText(landingCopy[locale].hero.definition)).toBeVisible();
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script?.textContent ?? "")).toEqual(landingJsonLd(locale));
  });

  it("offers the App Store at the top and at the bottom, the web app, and the other language", () => {
    render(<LandingPage locale="fr" />);
    expect(screen.getAllByRole("link", { name: "Connexion" })[0]).toHaveAttribute("href", "/login");
    expect(screen.getAllByRole("link", { name: "Télécharger dans l'App Store" })).toHaveLength(2);
    expect(screen.getByRole("link", { name: "English" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Comparatif" })).toHaveAttribute("href", "/fr/compare");
    expect(screen.getByRole("link", { name: "Courir toutes les rues" })).toHaveAttribute(
      "href",
      "/fr/courir-toutes-les-rues",
    );
  });

  it("sends every sign-in link to the address it is given", () => {
    render(<LandingPage locale="fr" signInHref="https://app.cityfil.run/login" />);
    for (const link of screen.getAllByRole("link", { name: "Connexion" }))
      expect(link).toHaveAttribute("href", "https://app.cityfil.run/login");
  });

  it("credits the map data", () => {
    render(<LandingPage locale="en" />);
    expect(screen.getByRole("link", { name: /OpenStreetMap contributors/ })).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/copyright",
    );
  });

  it.each(locales)("quotes the founder by name (%s)", (locale) => {
    render(<LandingPage locale={locale} />);
    const figure = screen.getByRole("figure");
    expect(figure).toHaveTextContent(FOUNDER_QUOTE[locale].text);
    expect(figure).toHaveTextContent(FOUNDER_QUOTE[locale].author);
  });
});

describe("landing copy", () => {
  it("tells the same story in both languages, scene for scene", () => {
    expect(landingCopy.fr.scenes.map(({ id }) => id)).toEqual(landingCopy.en.scenes.map(({ id }) => id));
    expect(landingCopy.fr.answers.items).toHaveLength(landingCopy.en.answers.items.length);
    expect(landingCopy.fr.titles.items).toHaveLength(landingCopy.en.titles.items.length);
    expect(landingCopy.fr.stage.podium).toHaveLength(3);
  });
});

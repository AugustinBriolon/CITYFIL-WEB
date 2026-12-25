import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FOUNDER_QUOTE } from "@/components/brand/founder-quote";
import type { LandingLocale } from "@/components/landing/landing-copy";

import { pressCopy } from "./press-copy";
import { PressPage } from "./press-page";

const locales: LandingLocale[] = ["en", "fr"];

describe("PressPage", () => {
  it.each(locales)("gives every fact, the founder's words and the other language (%s)", (locale) => {
    const copy = pressCopy[locale];
    render(<PressPage cityCount={1234} locale={locale} />);
    for (const fact of copy.facts) expect(screen.getByText(fact, { normalizer: (text) => text })).toBeVisible();
    expect(screen.getByRole("figure")).toHaveTextContent(FOUNDER_QUOTE[locale].text);
    expect(screen.getByRole("link", { name: copy.other.label })).toHaveAttribute("href", copy.other.href);
  });

  it("writes the number of cities as each language does", () => {
    const { unmount } = render(<PressPage cityCount={1234} locale="en" />);
    expect(screen.getByText(/1,234 cities have a page/)).toBeVisible();
    unmount();
    render(<PressPage cityCount={1234} locale="fr" />);
    expect(screen.getByText(/1\s234 villes ont une page/)).toBeVisible();
  });

  it("tells the same facts in both languages", () => {
    expect(pressCopy.fr.facts).toHaveLength(pressCopy.en.facts.length);
  });
});

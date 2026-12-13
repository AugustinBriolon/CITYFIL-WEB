import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IOS_APP_STORE_URL } from "@/lib/ios-app-store";
import { STORE_TAP_PATH } from "@/lib/store-tap";

import { AppStoreButton } from "./app-store-button";

afterEach(() => vi.unstubAllGlobals());

describe("AppStoreButton", () => {
  it("links to Cityfil on the App Store under Apple's wording", () => {
    render(<AppStoreButton source="landing" />);
    expect(screen.getByRole("link", { name: "Download on the App Store" })).toHaveAttribute("href", IOS_APP_STORE_URL);
  });

  it("is as wide and as tall as the Strava connect button it sits under", () => {
    render(<AppStoreButton source="landing" />);
    expect(screen.getByRole("link")).toHaveClass("h-12", "w-[237px]");
  });

  it("reports a tap with its page and language, and still follows the link", () => {
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon });
    render(<AppStoreButton source="city" locale="fr" />);

    const followed = fireEvent.click(screen.getByRole("link"));

    expect(sendBeacon).toHaveBeenCalledExactlyOnceWith(
      STORE_TAP_PATH,
      JSON.stringify({ source: "city", locale: "fr" }),
    );
    expect(followed).toBe(true);
  });

  it("still follows the link in a browser without beacons", () => {
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: undefined });
    render(<AppStoreButton source="landing" />);

    expect(fireEvent.click(screen.getByRole("link"))).toBe(true);
  });
});

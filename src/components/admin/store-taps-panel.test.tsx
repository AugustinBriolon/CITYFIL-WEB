import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StoreTapsPanel } from "./store-taps-panel";

const cells = (name: string) =>
  within(screen.getByRole("row", { name: new RegExp(`^${name}`) }))
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("StoreTapsPanel", () => {
  it("shows the taps of each page and their total over 7 and 28 days", () => {
    render(
      <StoreTapsPanel
        counts={[
          { source: "city", last7Days: 4, last28Days: 12 },
          { source: "landing", last7Days: 1, last28Days: 3 },
        ]}
      />,
    );

    expect(cells("City pages")).toEqual(["4", "12"]);
    expect(cells("Home page")).toEqual(["1", "3"]);
    expect(cells("All pages")).toEqual(["5", "15"]);
  });

  it("shows zeros before the first tap", () => {
    render(<StoreTapsPanel counts={[]} />);

    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(cells("All pages")).toEqual(["0", "0"]);
  });

  it("shows a page it has no name for as it is stored", () => {
    render(<StoreTapsPanel counts={[{ source: "pricing", last7Days: 2, last28Days: 2 }]} />);

    expect(cells("pricing")).toEqual(["2", "2"]);
  });
});

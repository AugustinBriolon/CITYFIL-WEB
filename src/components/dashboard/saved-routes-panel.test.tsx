import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { SavedRouteSummary } from "@/lib/routes/saved-route";
import fixture from "@tests/fixtures/saved-route.json";

import { SavedRoutesPanel } from "./saved-routes-panel";

const montreuil = fixture as unknown as SavedRouteSummary;
const paris = { ...montreuil, id: "paris", areaId: 7444, cityName: "Paris", name: "Canal loop" };

function renderPanel(props: Partial<React.ComponentProps<typeof SavedRoutesPanel>> = {}) {
  const actions = { onOpen: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() };
  render(<SavedRoutesPanel routes={[paris, montreuil]} city={null} openRouteId={null} {...actions} {...props} />);
  return actions;
}

describe("SavedRoutesPanel", () => {
  it("lists every city's routes under its city, and opens, deletes and closes", async () => {
    const { onOpen, onDelete, onClose } = renderPanel();

    const inParis = within(screen.getByRole("region", { name: "Paris" }));
    await userEvent.click(inParis.getByRole("button", { name: "Show Canal loop on the map" }));
    await userEvent.click(inParis.getByRole("button", { name: "Delete Canal loop" }));
    await userEvent.click(screen.getByRole("button", { name: "Close saved routes" }));

    expect(within(screen.getByRole("region", { name: "Montreuil" })).getByText(montreuil.name)).toBeInTheDocument();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("paris");
    expect(onDelete).toHaveBeenCalledExactlyOnceWith("paris");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says which route is on the map", () => {
    renderPanel({ openRouteId: "paris" });
    expect(screen.getByRole("button", { name: "Show Canal loop on the map" })).toHaveAttribute("aria-pressed", "true");
  });

  it("leads to the planner, in that city, when a city has none", () => {
    renderPanel({ routes: [], city: { areaId: 7444, name: "Paris" } });
    expect(screen.getByText(/No route saved in Paris yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plan a route" })).toHaveAttribute("href", "/plan?city=7444");
  });
});

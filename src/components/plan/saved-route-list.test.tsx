import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { SavedRouteSummary } from "@/lib/routes/saved-route";
import fixture from "@tests/fixtures/saved-route.json";

import { SavedRouteList } from "./saved-route-list";

const route = fixture as unknown as SavedRouteSummary;

describe("SavedRouteList", () => {
  it("says where a saved route will show up when there is none yet", () => {
    render(<SavedRouteList routes={[]} onDelete={vi.fn()} />);
    expect(screen.getByText(/shows up in Cityfil on your iPhone/)).toBeInTheDocument();
  });

  it("lists a route with its length, time, shape and day, and deletes it", async () => {
    const onDelete = vi.fn();
    render(<SavedRouteList routes={[route]} onDelete={onDelete} />);

    expect(screen.getByText("2.1 km · 13 min")).toBeInTheDocument();
    expect(screen.getByText("Loop · Dec 4, 2026")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: `Delete ${route.name}` }));
    expect(onDelete).toHaveBeenCalledWith(route.id);
  });
});

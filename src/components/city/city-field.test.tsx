import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CityField, nearestCentre } from "./city-field";

const CITIES = [
  { slug: "tarbes", name: "Tarbes" },
  { slug: "pau", name: "Pau" },
];
const CENTRES = [
  ["pau", -0.36, 43.32],
  ["tarbes", 0.07, 43.23],
];

function visitorAt(position: [number, number] | null) {
  const getCurrentPosition = vi.fn((found: PositionCallback, refused: PositionErrorCallback) =>
    position
      ? found({ coords: { longitude: position[0], latitude: position[1] } } as GeolocationPosition)
      : refused({} as GeolocationPositionError),
  );
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
}

describe("CityField", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("picks the city nearest the visitor, without sending their position", async () => {
    const user = userEvent.setup();
    visitorAt([0.08, 43.24]);
    const fetch = vi.fn(async () => Response.json(CENTRES));
    vi.stubGlobal("fetch", fetch);
    render(<CityField cities={CITIES} centresHref="/villes.json" />);

    await user.click(screen.getByRole("button", { name: "Autour de moi" }));

    expect(await screen.findByText(/Ville la plus proche\s: Tarbes\./)).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("tarbes");
    expect(fetch.mock.calls).toEqual([["/villes.json"]]);
  });

  it("leaves the list to choose from when the position is refused", async () => {
    const user = userEvent.setup();
    visitorAt(null);
    render(<CityField cities={CITIES} centresHref="/villes.json" />);
    await user.click(screen.getByRole("button", { name: "Autour de moi" }));
    expect(await screen.findByText(/Position indisponible/)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox"), "pau");
    expect(screen.getByRole("combobox")).toHaveValue("pau");
  });
});

it("finds no city around a visitor far from all of them", () => {
  expect(nearestCentre([["tarbes", 0.07, 43.23]], [2.35, 48.85])).toBeNull();
});

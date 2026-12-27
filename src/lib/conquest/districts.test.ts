import { describe, expect, it } from "vitest";

import { compassNames, DISTRICT_MAX_METERS, groupDistricts, splitLargeZone, type District } from "./districts";

const at = (name: string, meters: number, x: number, y = 0): District => ({ name, meters, center: [x, y] });
const names = (groups: { name: string }[]) => groups.map((group) => group.name).sort();

describe("groupDistricts", () => {
  it("puts numbered districts of one place together", () => {
    const groups = groupDistricts([at("Roquette 1", 2_000, 0), at("Roquette 2", 2_000, 1), at("Bégin", 4_000, 2)], []);

    expect(groups).toEqual([
      { name: "Roquette", members: [0, 1] },
      { name: "Bégin", members: [2] },
    ]);
  });

  it("leaves out what planners add to a name", () => {
    const districts = [at("ZAC de Charlebourg", 4_000, 0), at("Gabriel Péri-Îlot 26", 4_000, 1)];

    expect(names(groupDistricts(districts, []))).toEqual(["Charlebourg", "Gabriel Péri"]);
  });

  it("joins a tiny one to the neighbour it shares most border with, under the larger one's name", () => {
    const districts = [at("Plaisance", 5_000, 0), at("Médéric", 6_000, 2), at("Sartoris", 900, 1)];

    expect(
      groupDistricts(districts, [
        [0, 2, 10],
        [1, 2, 40],
      ]),
    ).toEqual([
      { name: "Plaisance", members: [0] },
      { name: "Médéric", members: [1, 2] },
    ]);
  });

  it("joins two halves of a place under its own name", () => {
    const districts = [at("Rue de Brest Est", 2_000, 0), at("Rue de Brest Ouest", 2_500, 1), at("Mail", 9_000, 2)];

    expect(
      names(
        groupDistricts(districts, [
          [0, 1, 5],
          [0, 2, 50],
        ]),
      ),
    ).toEqual(["Mail", "Rue de Brest"]);
  });

  it("joins one that touches nothing to the nearest", () => {
    const districts = [at("Port", 500, 0), at("Bourg", 5_000, 1), at("Lande", 9_000, 9)];

    expect(groupDistricts(districts, [])).toContainEqual({ name: "Bourg", members: [0, 1] });
  });

  it("cuts a place too large for one win in two, along its longer side", () => {
    const districts = Array.from({ length: 6 }, (_, index) => at(`Roquette ${index + 1}`, 5_000, 0, index));

    expect(groupDistricts(districts, [])).toEqual([
      { name: "Roquette Sud", members: [0, 1, 2] },
      { name: "Roquette Nord", members: [3, 4, 5] },
    ]);
  });
});

describe("splitLargeZone", () => {
  const streets = (count: number, meters: number) =>
    Array.from({ length: count }, (_, index) => ({ east: index * 100, north: index % 2, meters }));

  it("leaves a place within reach whole", () => {
    expect(splitLargeZone("Le Paradis", streets(4, 5_000))).toMatchObject([
      { name: "Le Paradis", members: [0, 1, 2, 3] },
    ]);
  });

  it("cuts one district into halves of equal length across its longer side, each named by where it lies", () => {
    const parts = splitLargeZone("Le Paradis", streets(8, 5_000));

    expect(parts.map(({ name, members }) => [name, members])).toEqual([
      ["Le Paradis Ouest", [0, 1, 2, 3]],
      ["Le Paradis Est", [4, 5, 6, 7]],
    ]);
    expect(parts[0]!.box.east).toBe(parts[1]!.box.west);
  });

  it("cuts a town across, not across the one long road that leaves it", () => {
    const road = [5_000, 10_000].map((north) => ({ east: 0, north, meters: 5_000 }));
    const parts = splitLargeZone("Le Paradis", [...streets(12, 2_500), ...road]);

    expect(parts.map((part) => part.box.north)).toEqual([Infinity, Infinity]);
    expect(parts.map((part) => part.name)).toEqual(["Le Paradis Ouest", "Le Paradis Est"]);
  });

  it("goes on until every part is within reach, keeping every street once and every name apart", () => {
    const all = Array.from({ length: 1_300 }, (_, index) => ({
      east: (index % 37) * 100,
      north: Math.floor(index / 37) * 100,
      meters: 100,
    }));
    const parts = splitLargeZone("Causses-Dourbie", all);

    expect(parts.flatMap(({ members }) => members).sort((a, b) => a - b)).toEqual(all.map((_, index) => index));
    expect(parts.every(({ members }) => members.length * 100 <= DISTRICT_MAX_METERS)).toBe(true);
    expect(new Set(parts.map(({ name }) => name)).size).toBe(parts.length);
    for (const { box, members } of parts) {
      for (const { east, north } of members.map((index) => all[index]!)) {
        expect(east >= box.west && east < box.east && north >= box.south && north < box.north).toBe(true);
      }
    }
  });

  it("gives letters to a name that says a side already", () => {
    const named = (name: string) => splitLargeZone(name, streets(8, 5_000)).map((part) => part.name);

    expect(named("Millau Ouest")).toEqual(["Millau Ouest A", "Millau Ouest B"]);
    expect(named("Est")).toEqual(["Est A", "Est B"]);
    expect(named("Yaiza Sud-Ouest 1")).toEqual(["Yaiza Sud-Ouest 1A", "Yaiza Sud-Ouest 1B"]);
  });

  it("keeps streets that all lie on one spot together", () => {
    expect(
      splitLargeZone(
        "Quai",
        Array.from({ length: 3 }, () => ({ east: 0, north: 0, meters: 9_000 })),
      ),
    ).toHaveLength(1);
  });
});

describe("compassNames", () => {
  it("names places by where they lie, the middle one first of all", () => {
    expect(
      compassNames([
        { east: 1, north: 1 },
        { east: 0, north: 100 },
        { east: -80, north: -80 },
      ]),
    ).toEqual(["Centre", "Nord", "Sud-Ouest"]);
  });

  it("numbers two on the same side, and gives two halves no centre", () => {
    expect(
      compassNames([
        { east: 0, north: 1 },
        { east: 50, north: 0 },
        { east: 90, north: 5 },
      ]),
    ).toEqual(["Centre", "Est 1", "Est 2"]);
    expect(
      compassNames([
        { east: -5, north: 0 },
        { east: 5, north: 0 },
      ]),
    ).toEqual(["Ouest", "Est"]);
  });
});

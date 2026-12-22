import { describe, expect, it } from "vitest";

import { compassNames, groupDistricts, type District } from "./districts";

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

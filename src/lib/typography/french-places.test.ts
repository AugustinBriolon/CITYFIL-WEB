import { describe, expect, it } from "vitest";

import { ofCity, toCity } from "./french-places";

describe("a city's name after a preposition", () => {
  it.each([
    ["Tarbes", "à Tarbes", "de Tarbes"],
    ["Le Havre", "au Havre", "du Havre"],
    ["Les Ulis", "aux Ulis", "des Ulis"],
    ["La Ciotat", "à La Ciotat", "de La Ciotat"],
    ["L'Union", "à L'Union", "de L'Union"],
    ["Arles", "à Arles", "d'Arles"],
    ["Évreux", "à Évreux", "d'Évreux"],
    ["Yvetot", "à Yvetot", "d'Yvetot"],
    ["Yutz", "à Yutz", "de Yutz"],
    ["Levallois-Perret", "à Levallois-Perret", "de Levallois-Perret"],
    ["Lespinasse", "à Lespinasse", "de Lespinasse"],
  ])("%s", (name, to, of) => {
    expect([toCity(name), ofCity(name)]).toEqual([to, of]);
  });
});

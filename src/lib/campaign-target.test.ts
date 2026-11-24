import { describe, expect, it } from "vitest";
import { cityMatches, targetProblem, targetText } from "./campaign-target";

describe("quién puede participar", () => {
  it("sin filtros, cualquiera", () => {
    expect(targetProblem({}, {})).toBeNull();
    expect(targetProblem({ target_gender: "any", target_cities: [] }, { gender: null, city: null })).toBeNull();
  });

  it("solo chicos / solo chicas", () => {
    expect(targetProblem({ target_gender: "male" }, { gender: "hombre" })).toBeNull();
    expect(targetProblem({ target_gender: "male" }, { gender: "mujer" })).toMatch(/chicos/);
    expect(targetProblem({ target_gender: "male" }, { gender: "grupo" })).toMatch(/chicos/);
    expect(targetProblem({ target_gender: "female" }, { gender: "mujer" })).toBeNull();
    expect(targetProblem({ target_gender: "female" }, { gender: null })).toMatch(/chicas/);
  });

  it("ciudad: texto libre del creador, sin tildes ni mayúsculas", () => {
    expect(cityMatches("Madrid, España", ["Madrid"])).toBe(true);
    expect(cityMatches("malaga", ["Málaga"])).toBe(true);
    expect(cityMatches("Getafe", ["Madrid"])).toBe(false);
    expect(cityMatches("Valencia de Don Juan", ["Valencia"])).toBe(true);
    expect(targetProblem({ target_cities: ["Madrid", "Bilbao"] }, { city: "Bilbao" })).toBeNull();
    expect(targetProblem({ target_cities: ["Madrid"] }, { city: null })).toMatch(/pon tu ciudad/);
  });

  it("texto para la ficha", () => {
    expect(targetText({ target_gender: "any", target_cities: [] })).toBeNull();
    expect(targetText({ target_gender: "female", target_cities: ["Madrid", "Barcelona"] })).toBe("Solo chicas · Madrid, Barcelona");
  });
});

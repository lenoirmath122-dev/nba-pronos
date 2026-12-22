import { describe, expect, it } from "vitest";
import { scoreTerms } from "./breakdown";

const sum = (terms: { points: number }[]) => terms.reduce((total, term) => total + term.points, 0);

describe("scoreTerms", () => {
  it("sans combo : trois termes dont la somme est le total", () => {
    const terms = scoreTerms({ matchesPoints: 46, betsPoints: 15, bracketPoints: 8, bonusPoints: 0 });
    expect(terms.map((term) => term.label)).toEqual(["Pronos de match", "Pronos perso", "Bracket"]);
    expect(sum(terms)).toBe(69);
  });

  it("avec combo : le combo est un terme de l'addition", () => {
    const terms = scoreTerms({ matchesPoints: 46, betsPoints: 15, bracketPoints: 8, bonusPoints: 23 });
    expect(terms.at(-1)).toEqual({ label: "Combo de Noël", points: 23 });
    expect(sum(terms)).toBe(92);
  });
});

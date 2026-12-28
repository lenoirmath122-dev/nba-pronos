import { describe, expect, it, vi } from "vitest";
import { exactFraction, isInclusiveRatioText } from "./comparisonCodes";
import { teamRowsValue } from "./resolveBetsShared";

vi.mock("server-only", () => ({}));

describe("duel avec facteur", () => {
  it("retrouve la fraction exacte derrière l'arrondi de l'IA", () => {
    expect(exactFraction(0.33)).toBe(1 / 3);
    expect(exactFraction(0.667)).toBe(2 / 3);
    expect(exactFraction(0.25)).toBe(0.25);
    expect(exactFraction(2)).toBe(2);
  });
  it("« au moins un quart » accepte l'égalité, « plus d'un quart » non", () => {
    expect(isInclusiveRatioText("Tatum marque au moins 1 quart des points de son équipe")).toBe(true);
    expect(isInclusiveRatioText("Tatum met plus d'un quart des points de son équipe")).toBe(false);
  });
});

describe("teamRowsValue", () => {
  const rows = [{ pts: 10, fg3m: 2, fg3a: 4 }, { pts: 20, fg3m: 1, fg3a: 6 }];
  it("somme une stat comptée, calcule un pourcentage sur toute l'équipe", () => {
    expect(teamRowsValue("pts", rows)).toBe(30);
    expect(teamRowsValue("fg3", rows)).toBeCloseTo(0.3);
    expect(teamRowsValue("fg3", [{ fg3m: 0, fg3a: 0 }])).toBeNull();
  });
});

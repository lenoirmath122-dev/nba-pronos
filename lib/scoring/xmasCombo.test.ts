import { describe, expect, it } from "vitest";
import { computeXmasCombo, formatMultiplier, isXmasComboReady, xmasMultiplier, type XmasMatch, type XmasPrediction } from "./xmasCombo";

const finished = (ids: string[]): XmasMatch[] => ids.map((id) => ({ id, status: "FINISHED" }));
const M5 = finished(["m1", "m2", "m3", "m4", "m5"]);

/** Un prono : bon vainqueur = 10 + 5 de bonus d'écart ; mauvais = 0. */
function picks(userId: string, results: Record<string, boolean>): XmasPrediction[] {
  return Object.entries(results).map(([matchId, ok]) => ({
    userId,
    matchId,
    isWinnerCorrect: ok,
    pointsAwarded: ok ? 15 : 0,
  }));
}

describe("xmasMultiplier", () => {
  it("0 à 2 bons vainqueurs : pas de bonus", () => {
    expect([0, 1, 2].map(xmasMultiplier)).toEqual([1, 1, 1]);
  });
  it("paliers 3, 4, 5", () => {
    expect([3, 4, 5].map(xmasMultiplier)).toEqual([1.25, 1.5, 2]);
  });
});

describe("computeXmasCombo", () => {
  it("2 bons sur 5 : aucune ligne", () => {
    const p = picks("u", { m1: true, m2: true, m3: false, m4: false, m5: false });
    expect(computeXmasCombo(M5, p)).toEqual([]);
  });

  it("3 bons : x1,25, bonus arrondi (45 x 0,25 = 11,25 -> 11)", () => {
    const p = picks("u", { m1: true, m2: true, m3: true, m4: false, m5: false });
    expect(computeXmasCombo(M5, p)).toEqual([{ userId: "u", goodWinners: 3, multiplier: 1.25, basePoints: 45, points: 11 }]);
  });

  it("4 bons : x1,5 (60 x 0,5 = 30)", () => {
    const p = picks("u", { m1: true, m2: true, m3: true, m4: true, m5: false });
    expect(computeXmasCombo(M5, p)?.[0]).toMatchObject({ goodWinners: 4, multiplier: 1.5, basePoints: 60, points: 30 });
  });

  it("5 bons : x2 (75 de bonus)", () => {
    const p = picks("u", { m1: true, m2: true, m3: true, m4: true, m5: true });
    expect(computeXmasCombo(M5, p)?.[0]).toMatchObject({ goodWinners: 5, multiplier: 2, basePoints: 75, points: 75 });
  });

  it("pronos partiels : 3 matchs joués, 3 bons -> x1,25", () => {
    const p = picks("u", { m1: true, m2: true, m3: true });
    expect(computeXmasCombo(M5, p)?.[0]).toMatchObject({ goodWinners: 3, multiplier: 1.25, points: 11 });
  });

  it("arrondi à l'entier (7,5 -> 8)", () => {
    const p: XmasPrediction[] = ["m1", "m2", "m3"].map((matchId) => ({ userId: "u", matchId, isWinnerCorrect: true, pointsAwarded: 10 }));
    // base 30 x 0,25 = 7,5 -> 8
    expect(computeXmasCombo(M5, p)?.[0].points).toBe(8);
  });

  it("match annulé : réglé mais jamais compté comme bon vainqueur", () => {
    const matches: XmasMatch[] = [...finished(["m1", "m2", "m3", "m4"]), { id: "m5", status: "CANCELLED" }];
    const p = [
      ...picks("u", { m1: true, m2: true, m3: true, m4: true }),
      { userId: "u", matchId: "m5", isWinnerCorrect: true, pointsAwarded: 15 }, // ne doit pas compter
    ];
    expect(computeXmasCombo(matches, p)?.[0]).toMatchObject({ goodWinners: 4, basePoints: 60 });
  });

  it("un match non terminé (en cours, reporté, programmé) : pas de calcul", () => {
    for (const status of ["SCHEDULED", "LIVE", "POSTPONED"]) {
      const matches: XmasMatch[] = [...finished(["m1", "m2", "m3", "m4"]), { id: "m5", status }];
      expect(computeXmasCombo(matches, picks("u", { m1: true, m2: true, m3: true }))).toBeNull();
    }
  });

  it("aucun match, ou tous annulés : pas de calcul", () => {
    expect(computeXmasCombo([], [])).toBeNull();
    expect(isXmasComboReady([{ id: "m1", status: "CANCELLED" }])).toBe(false);
  });

  it("plusieurs joueurs, tri par bonus décroissant, points null = 0", () => {
    const p = [
      ...picks("a", { m1: true, m2: true, m3: true }),
      ...picks("b", { m1: true, m2: true, m3: true, m4: true, m5: true }),
      { userId: "c", matchId: "m1", isWinnerCorrect: null, pointsAwarded: null },
    ];
    expect(computeXmasCombo(M5, p)?.map((r) => r.userId)).toEqual(["b", "a"]);
  });
});

describe("formatMultiplier", () => {
  it("virgule française", () => {
    expect([1.25, 1.5, 2].map(formatMultiplier)).toEqual(["x1,25", "x1,5", "x2"]);
  });
});

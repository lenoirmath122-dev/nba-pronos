import { describe, expect, it } from "vitest";
import { attemptsTotals, splitWarnings, viewStats, warningLabel } from "./present";

describe("présentation", () => {
  it("sépare les avertissements bloquants", () => {
    const w = splitWarnings([{ code: "ecart_total", bloquant: true, detail: "x" }, { code: "bonus_en_attente", bloquant: false, detail: "y" }, null, { nope: 1 }]);
    expect(w.blocking).toHaveLength(1);
    expect(w.others).toHaveLength(1);
    expect(splitWarnings(undefined)).toEqual({ blocking: [], others: [] });
  });
  it("cumule coût et replis", () => {
    expect(attemptsTotals({ league: { costUsd: 0.01, fallbacks: 1 }, personal: { costUsd: 0.02, fallbacks: 2 } })).toEqual({ costUsd: 0.03, fallbacks: 3 });
    expect(attemptsTotals(null)).toEqual({ costUsd: 0, fallbacks: 0 });
  });
  it("compte les vues par source", () => {
    expect(viewStats([{ source: "auto" }, { source: "auto" }, { source: "push" }, { source: "?" }])).toEqual({ total: 4, bySource: { auto: 2, push: 1, email: 0, history: 0 } });
  });
  it("garde le code d'un avertissement inconnu", () => {
    expect(warningLabel("zzz")).toBe("zzz");
  });
});

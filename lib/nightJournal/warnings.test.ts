import { describe, expect, it } from "vitest";
import { buildNightJournalFacts } from "./index";
import { bet, match, night, player, pred, standings } from "./testFixtures";

const codes = (f: ReturnType<typeof buildNightJournalFacts>) => f.avertissements.map((w) => w.code);
const clean = () => night({ players: [player("a")], predictions: [pred("a")], ...standings({ a: 0 }, { a: 3 }) });

describe("avertissements", () => {
  it("nuit propre : aucun", () => {
    const f = buildNightJournalFacts(clean());
    expect(f.avertissements).toEqual([]);
    expect(f.bloque).toBe(false);
  });

  it("écart total snapshot vs éléments : bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), ...standings({ a: 0 }, { a: 9 }) }));
    expect(f.avertissements[0]).toMatchObject({ code: "ecart_total", bloquant: true });
    expect(f.bloque).toBe(true);
  });

  it("match non terminé : bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), matches: [match("m1", { status: "LIVE" })] }));
    expect(f.avertissements.find((w) => w.code === "match_non_termine")?.bloquant).toBe(true);
  });

  it("prono non calculé : bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), predictions: [pred("a", { scored: false })] }));
    expect(f.avertissements.find((w) => w.code === "prono_non_calcule")?.bloquant).toBe(true);
  });

  it("bonus en attente : non bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), bets: [bet("a", { status: "VALIDATED", pointsAwarded: null })] }));
    expect(f.avertissements).toEqual([expect.objectContaining({ code: "bonus_en_attente", bloquant: false })]);
    expect(f.bloque).toBe(false);
  });

  it("correction admin : non bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), predictions: [pred("a", { adminCorrected: true })] }));
    expect(f.avertissements).toEqual([expect.objectContaining({ code: "correction_admin", bloquant: false })]);
  });

  it("bonus sur un joueur absent du match : non bloquant, jamais mis en avant", () => {
    const f = buildNightJournalFacts(night({
      players: [player("a")],
      bets: [bet("a", { subjectInMatch: false, pointsAwarded: 9 })],
      ...standings({ a: 0 }, { a: 9 }),
    }));
    expect(codes(f)).toContain("bonus_joueur_absent");
    expect(f.bloque).toBe(false);
    expect(f.rubriques.map((r) => r.categorie)).not.toContain("coup_de_genie");
  });

  it("info absente : pas d'avertissement joueur absent", () => {
    const f = buildNightJournalFacts(night({ ...clean(), bets: [bet("a")], ...standings({ a: 0 }, { a: 12 }) }));
    expect(codes(f)).not.toContain("bonus_joueur_absent");
  });

  it("pas de prochain match : non bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), nextMatch: null }));
    expect(f.avertissements).toEqual([expect.objectContaining({ code: "pas_de_prochain_match", bloquant: false })]);
  });

  it("doublon d'édition : bloquant", () => {
    const f = buildNightJournalFacts(night({ ...clean(), existingEditionForDate: true }));
    expect(f.avertissements).toEqual([expect.objectContaining({ code: "doublon_edition", bloquant: true })]);
  });
});

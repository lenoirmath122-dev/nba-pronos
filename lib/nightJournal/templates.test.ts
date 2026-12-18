import { describe, expect, it } from "vitest";
import { buildNightJournalFacts, leagueTemplate, personalTemplate, rubriqueTemplate, type Scenario } from "./index";
import { fixtureNight } from "./testFixtures";

const SCENARIOS: Scenario[] = ["aucun_prono", "bonus_seul", "zero_point", "sauve_par_le_bonus", "ecart_exact", "sans_faute", "bon_vainqueur", "nuit_mitigee"];
const MONEY = /€|euro|cagnotte|argent|dollar|\$/i;

describe("gabarits de repli", () => {
  for (const id of ["christmas-2026-12-18", "nba_cup-2026-12-09", "default-2026-11-28"]) {
    describe(id, () => {
      const facts = buildNightJournalFacts(fixtureNight(id));
      const textes = [
        ...Object.values(facts.joueurs).map((p) => personalTemplate(p, facts)),
        ...facts.rubriques.map((r) => rubriqueTemplate(r, facts)),
        leagueTemplate(facts, facts.rubriques),
      ];

      it("tous les champs remplis, sans vocabulaire d'argent réel ni trou de gabarit", () => {
        for (const t of textes) {
          for (const v of Object.values(t)) {
            expect(v.trim().length).toBeGreaterThan(0);
            expect(v).not.toMatch(MONEY);
            expect(v).not.toMatch(/undefined|NaN|null|\[object/);
          }
        }
      });

      it("« Ma nuit » tutoie", () => {
        for (const p of Object.values(facts.joueurs)) {
          const t = personalTemplate(p, facts);
          expect(`${t.chapeau} ${t.intro}`).toMatch(/\b(tu|ta|ton|tes|te|t')\b/i);
        }
      });
    });
  }

  it("couvre les huit scénarios", () => {
    const seen = new Set<Scenario>();
    for (const id of ["christmas-2026-12-18", "nba_cup-2026-12-09", "default-2026-11-28"]) {
      const f = buildNightJournalFacts(fixtureNight(id));
      Object.values(f.joueurs).forEach((p) => seen.add(p.scenario));
    }
    // « ecart_exact » est couvert par les tests synthétiques de facts.test.ts
    expect(SCENARIOS.filter((s) => !seen.has(s) && s !== "ecart_exact")).toEqual([]);
  });

  it("l'évolution de rang vient des faits, pas du texte", () => {
    const f = buildNightJournalFacts(fixtureNight("nba_cup-2026-12-09"));
    const p = f.joueurs["Joueur 03"];
    expect(personalTemplate(p, f).intro).toContain(`gagnes ${p.evolution} place`);
  });

  it("premier classement annoncé comme tel", () => {
    const f = buildNightJournalFacts(fixtureNight("christmas-2026-12-18"));
    expect(personalTemplate(f.joueurs["Joueur 05"], f).intro).toContain("Premier classement");
  });
});

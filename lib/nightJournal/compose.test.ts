import { describe, expect, it } from "vitest";
import { extractTokenUserIds } from "@/lib/weeklyPopup/tokens";
import { templateEdition } from "./compose";
import { sampleInput, sampleNightJournalView, sampleProfiles, SAMPLE_NIGHTS } from "./sampleView";

describe("composeContent / templateEdition", () => {
  const { content, personals, facts } = templateEdition(sampleInput("christmas-2026-12-18"), "c1");

  it("respecte le contrat et le thème de la compétition", () => {
    expect(content.schemaVersion).toBe(1);
    expect(content.themeKey).toBe("christmas");
    expect(content.recapDate).toBe("2026-12-18");
    expect(content.editionLabel).toBe("Christmas Cup · vendredi 18 décembre");
    expect(content.resultats.map((r) => r.score)).toEqual(["PHI 111–108 DAL"]);
  });

  it("stocke les joueurs en jetons, jamais en libellé", () => {
    const text = JSON.stringify(content.league);
    expect(text).not.toMatch(/Joueur \d{2}/);
    const featured = content.league.sections.flatMap((s) => s.featuredUserIds);
    const tokens = new Set(extractTokenUserIds(text));
    for (const id of featured) expect(tokens.has(id)).toBe(true);
    const allowed = new Set([...featured, ...content.league.bilan.podium.map((p) => p.userId)]);
    for (const id of tokens) expect(allowed.has(id)).toBe(true);
  });

  it("garde les chiffres du paquet de faits dans l'édition perso", () => {
    const mvp = facts.rubriques.find((r) => r.categorie === "mvp_de_la_nuit")!.joueurs[0];
    const me = personals.find((p) => p.userId === mvp)!;
    expect(me.chiffres.pointsNuit).toBe(22);
    expect(me.chiffres.rang).toEqual({ rang: 1, exAequo: false, total: 22 });
    expect(me.chiffres.premierClassement).toBe(true);
    expect(me.citeDansLaLigue).toBe(true);
  });

  it("liste tous les pronos de la nuit, sans brouillon", () => {
    const m = content.allPronos[0];
    expect(m.pronos).toHaveLength(17);
    expect(m.pronos.filter((p) => p.choix === "PHI")).toHaveLength(11);
    expect(m.bonus.filter((b) => b.statut === "réussi")).toHaveLength(9);
  });
});

describe("sampleNightJournalView", () => {
  it("résout les jetons en noms pour chaque nuit d'exemple", () => {
    for (const night of SAMPLE_NIGHTS) {
      const view = sampleNightJournalView(night, sampleProfiles(night)[0].userId);
      expect(JSON.stringify(view)).not.toContain("{{u:");
      expect(view.me).not.toBeNull();
    }
  });
});

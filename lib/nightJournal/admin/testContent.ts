import type { JournalEditionContent } from "../content";

// Contenu minimal pour les tests du Lot 3 (deux joueurs, deux rubriques).
export const U1 = "11111111-1111-4111-8111-111111111111";
export const U2 = "22222222-2222-4222-8222-222222222222";

export function testContent(): JournalEditionContent {
  return {
    schemaVersion: 1,
    recapDate: "2026-12-18",
    competition: { id: "c1", label: "Christmas Cup" },
    themeKey: "christmas",
    editionLabel: "Christmas Cup · vendredi 18 décembre",
    resultats: [],
    league: {
      titre: `Nuit de gala pour {{u:${U1}}}`,
      chapeau: "Un chapeau.",
      intro: `{{u:${U1}}} devant {{u:${U2}}}.`,
      motDeMathieu: null,
      sections: [
        { id: "mvp_de_la_nuit", categorie: "mvp_de_la_nuit", surtitre: "MVP", titre: "Le MVP", texte: `{{u:${U1}}} a tout raflé.`, chute: "Bravo.", featuredUserIds: [U1], hidden: false, locked: false, source: "ai" },
        { id: "le_presque", categorie: "le_presque", surtitre: "Le presque", titre: "Si près", texte: `{{u:${U2}}} a échoué de peu.`, chute: "Dommage.", featuredUserIds: [U2], hidden: false, locked: false, source: "ai" },
      ],
      bilan: { texte: "Bilan.", podium: [], bonus: { reussis: 0, tranches: 0 } },
      lockedFields: [],
      source: "ai",
    },
    allPronos: [],
    primaryAction: null,
    provisional: false,
  };
}

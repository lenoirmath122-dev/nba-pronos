// Test du ROUTAGE PAR MOT-CLÉ (Cadrage/Suivi/BILAN_GLOBAL_01_09_2026.md,
// chantier fiabilité & QA, 01/09/2026) -- déterministe, aucun appel Claude,
// aucune base de données. `routeBetDescription()` a été extraite de
// structureAndScoreBet() spécifiquement pour ce test (voir son commentaire
// dans structureAndScoreBet.ts) : zéro changement de comportement, le vrai
// code appelle désormais cette fonction au lieu de réévaluer 8 `if` en
// ligne -- donc CE test protège réellement le routage en production, pas
// une copie indépendante de la logique.
//
// Toutes les phrases ci-dessous viennent du corpus réel
// (Cadrage/Stats/types_de_paris_playoffs_2026.md), jamais inventées --
// même convention que le reste du projet.

import { describe, it, expect } from "vitest";
import { routeBetDescription } from "./structureAndScoreBet";

describe("routeBetDescription — chaque forme vers son propre schéma", () => {
  it.each([
    ["L'écart de points à la fin du 3ème quart-temps est strictement inférieur à 5.", "PERIOD"],
    // "quart" SANS "temps" (06/09/2026, GAPS_OUVERTS.md) -- phrasing exact
    // du gap réel confirmé (Cadrage/Suivi/archive/
    // GAPS_OUVERTS_journal_archive_jusquau_2026-09-06.md, cas "Simon").
    ["L'équipe qui gagne au début du 4e quart perd le match.", "PERIOD"],
    ["Les Knicks gagnent le premier quart.", "PERIOD"],
    ["Tor marque le plus de point à la mie-temps et Min remporte le match", "PERIOD"],
    ["Au moins deux joueurs du match ne joueront aucune minute (DNP).", "ROSTER_COUNT"],
    ["Le cinq majeur des Knicks marque plus de 68% des points totaux de l'équipe.", "ROSTER_SPLIT"],
    ["Jaylen Brown marque plus de points que tout autre joueur du match.", "SUPERLATIVE"],
    ["Orlando Magic reçoit exactement 2 fautes techniques dans le match.", "TECHNICAL_FOULS_COUNT"],
    ["Il y aura exactement 2 fautes techniques dans le match.", "TECHNICAL_FOULS_COUNT"],
    ["Devin Vassell inscrit le dernier panier du match.", "LAST_BASKET"],
    ["Victor Wembanyama réalise au moins 1 contre sur Chet Holmgren", "BLOCK_ON_PLAYER"],
    ["Nikola Jokic réalise un triple-double avec au moins 40 points et au moins 20 rebonds ou passes.", "COMBO_NESTED_OR"],
  ] as const)("%s -> %s", (description, expected) => {
    expect(routeBetDescription(description)).toBe(expected);
  });
});

describe("routeBetDescription — collisions documentées, l'ORDRE de vérification tranche", () => {
  it("'titulaires' + 'chacun' matche ROSTER_SPLIT ET ROSTER_COUNT -- ROSTER_COUNT gagne (vérifié en premier)", () => {
    // Exemple réel exact cité dans le commentaire de ROSTER_COUNT_KEYWORD_REGEX
    // (structureAndScoreBet.ts) comme motivation de cet ordre : une lecture
    // "somme" (ROSTER_SPLIT) serait fausse ici, c'est une condition
    // INDIVIDUELLE par joueur.
    expect(routeBetDescription("Les 10 joueurs titulaires marquent chacun plus de 8 points.")).toBe("ROSTER_COUNT");
  });

  it("un combo SANS 'ou' (simple, pas imbriqué) ne déclenche PAS COMBO_NESTED_OR -- retombe sur GENERAL", () => {
    // Cas réel du corpus : contient "et" mais jamais "ou" -- doit rester
    // sur le schéma combo simple partagé (structureBet.ts), pas le schéma
    // dédié à l'OU imbriqué.
    expect(routeBetDescription("Jalen Duren réalise un double-double et marque au moins 12 points.")).toBe("GENERAL");
  });

  it("le superlatif ('tout autre joueur') ne collisionne pas avec ROSTER_COUNT malgré le mot 'joueur'", () => {
    expect(routeBetDescription("De'Aaron Fox marque plus de points que tout autre joueur sur le terrain.")).toBe("SUPERLATIVE");
  });

  it("'quart de finale' (vocabulaire NBA Cup) ne déclenche PAS PERIOD malgré un ordinal + 'quart'", () => {
    expect(routeBetDescription("Les Knicks sont éliminés en quart de finale.")).not.toBe("PERIOD");
    expect(routeBetDescription("Les 4 quarts de finale sont joués le même soir.")).not.toBe("PERIOD");
  });
});

describe("routeBetDescription — « un joueur de <équipe> » (correctif Memphis, 20/10/2026)", () => {
  it.each([
    "Un joueur de Memphis marque + de 25 points.",
    "Un joueur des Grizzlies marque plus de 25 points.",
    "N'importe quel joueur de Memphis marque plus de 25 points.",
    "Un joueur du Thunder réalise un double-double.",
  ])("%s -> ROSTER_COUNT", (description) => {
    expect(routeBetDescription(description)).toBe("ROSTER_COUNT");
  });

  it.each([
    // Joueur nommé en apposition : reste un pari joueur classique.
    "Ja Morant, un joueur de Memphis, marque plus de 25 points.",
    // Comparaison à "n'importe quel joueur de X" : pas un comptage.
    "Jaylen Brown marque plus de points que n'importe quel joueur de Memphis.",
    "Paolo Banchero réalise un triple-double.",
  ])("%s -> reste hors ROSTER_COUNT", (description) => {
    expect(routeBetDescription(description)).not.toBe("ROSTER_COUNT");
  });
});

describe("routeBetDescription — paris réels passés par l'admin (revue du 28/10/2026)", () => {
  it.each([
    ["Trois joueurs en double double", "ROSTER_COUNT"],
    ["Aucun joueur ne réalise de triple double", "ROSTER_COUNT"],
    ["3 joueur ou plus des celtics a minimum 10 point", "ROSTER_COUNT"],
    ["Deux joueurs des Suns mettent plus de 15 points.", "ROSTER_COUNT"],
    ["SAS marque plus de 50 pts à la mi-tempw", "PERIOD"],
    ["Les jazz se prenne 10 points a la li temps", "PERIOD"],
    // Bilan des probas du 12/11/2026 : "un joueur" sans équipe = comptage sur le match.
    ["Un joueur met plus de 15 points ", "ROSTER_COUNT"],
  ])("%s -> %s", (description, expected) => {
    expect(routeBetDescription(description)).toBe(expected);
  });

  it.each([
    // Nombre de joueurs en milieu de phrase sans "ou plus" : pas capté.
    "Les Knicks gagnent avec deux joueurs à plus de 30 points.",
    "Jalen Brunson marque plus de 30 points.",
    "Les Pistons gagnent de plus de 10 points.",
  ])("%s -> reste hors ROSTER_COUNT", (description) => {
    expect(routeBetDescription(description)).not.toBe("ROSTER_COUNT");
  });
});

describe("routeBetDescription — GENERAL par défaut", () => {
  it("aucun mot-clé reconnu -> GENERAL (repli vers le schéma partagé structureBet.ts)", () => {
    expect(routeBetDescription("Paolo Banchero réalise un triple-double.")).toBe("GENERAL");
    expect(routeBetDescription("Jaylen Brown marque plus de 25 points.")).toBe("GENERAL");
  });
});

describe("routeBetDescription — faux « OU » et « quart des points » (28/12/2026)", () => {
  it.each([
    ["Murray réalise 6 passes ou plus et Green 5 passes ou plus", "GENERAL"],
    ["Lamelo réalise 5 passes ou plus, Hartenstein réalise 3 passes ou plus, Shai marque 20 points ou plus et Stirtz réalise moins de 15 de points/rebonds/passes", "GENERAL"],
    ["Tatum marque 10 points ou moins et Brown 20 points ou +", "GENERAL"],
    ["Tatum réalise un triple-double avec au moins 40 points et au moins 20 rebonds ou passes", "COMBO_NESTED_OR"],
    ["Tatum marque 30 points ou plus et prend 10 rebonds ou 10 passes", "COMBO_NESTED_OR"],
    ["Tatum marque au moins 1 quart des points de son équipe", "GENERAL"],
    ["Doncic marque au moins un tiers des points de son équipe", "GENERAL"],
    ["Boston marque plus de 40 points au 1er quart", "PERIOD"],
    ["Boston marque 1 quart de ses points au 3e quart-temps", "PERIOD"],
    ["Les Lakers mènent à chaque quart temps", "PERIOD"],
  ])("%s → %s", (description, expected) => {
    expect(routeBetDescription(description)).toBe(expected);
  });
});

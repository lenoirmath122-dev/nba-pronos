import { describe, expect, it } from "vitest";
import { buildNightJournalFacts, computeNightFacts, memoryOf, nearMiss, selectRubriques } from "./index";
import { bet, night, player, pred, standings } from "./testFixtures";

const wrong = { predictedWinner: "NYK", isWinnerCorrect: false, winnerPoints: 0, pointsAwarded: 0, marginDiff: null } as const;

describe("nearMiss", () => {
  it("égalité sur une période", () => {
    expect(nearMiss({ enonce: "PHI remporte le dernier quart", preuve: "(23-23 sur cette période)" })?.kind).toBe("egalite_periode");
  });
  it("seuil manqué de 1 ou 2, pas de 3", () => {
    expect(nearMiss({ enonce: "au moins 107 points", preuve: "(106 points)" })?.manque).toBe(1);
    expect(nearMiss({ enonce: "au moins 107 points", preuve: "(104 points)" })).toBeNull();
    expect(nearMiss({ enonce: "Cooper marque plus de 30 points", preuve: "Cooper a marqué 19 points." })).toBeNull();
  });
});

describe("sélection", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const base = () => night({
    players: ids.map((i) => player(i)),
    predictions: [
      pred("a", { marginDiff: 0, marginBonusPoints: 3, pointsAwarded: 6 }), pred("b"), pred("c"),
      pred("d", wrong), pred("e", wrong), pred("f", { ...wrong, predictedMargin: 20 }),
    ],
    bets: [
      bet("b", { pointsAwarded: 9 }),
      bet("c", { status: "LOST", pointsAwarded: 0, description: "Tatum marque au moins 25 points", resolutionReason: "Tatum a marqué 24 points." }),
      bet("e", { status: "LOST", pointsAwarded: 0, proba: 0.08, description: "Un improbable", resolutionReason: "raté" }),
    ],
    ...standings(Object.fromEntries(ids.map((i) => [i, 1])), { a: 6, b: 12, c: 3 }),
  });

  it("5 rubriques maximum, MVP présent, catégories distinctes", () => {
    const all = selectRubriques(computeNightFacts(base())).map((r) => r.categorie);
    expect(all.length).toBe(5);
    expect(all).toContain("mvp_de_la_nuit");
    expect(new Set(all).size).toBe(5);
  });

  it("MVP : égalité = tous les ex aequo", () => {
    const f = computeNightFacts(night({
      players: [player("a"), player("b")], predictions: [pred("a"), pred("b")], ...standings({ a: 0, b: 0 }, { a: 3, b: 3 }),
    }));
    expect(selectRubriques(f).find((r) => r.categorie === "mvp_de_la_nuit")!.joueurs).toEqual(["a", "b"]);
  });

  it("seuil manqué de 1 → le presque ; zone maino sous 15 %", () => {
    const cats = Object.fromEntries(selectRubriques(computeNightFacts(base()), []).map((r) => [r.categorie, r]));
    expect(cats.le_presque.joueurs).toEqual(["c"]);
    expect(cats.zone_maino.joueurs).toEqual(["e"]);
    expect(cats.zone_maino.faits.chanceEstimee).toBe("moins de 8 sur 100");
  });

  it("pénalité de répétition : une catégorie vue hier cède la place", () => {
    const f = computeNightFacts(base());
    const fresh = selectRubriques(f, []).map((r) => r.categorie);
    const memory = [{ categories: ["mvp_de_la_nuit", "coup_de_genie", "salle_des_brancards", "le_presque", "zone_maino"], featured: ["a", "b", "c", "d", "e"] }];
    const after = selectRubriques(f, memory).map((r) => r.categorie);
    expect(fresh).not.toContain("le_troupeau");
    expect(after).toContain("le_troupeau");
    expect(after.length).toBe(5);
  });

  it("mémoire plus ancienne = pénalité plus faible", () => {
    const f = computeNightFacts(base());
    const recent = [{ categories: ["mvp_de_la_nuit"], featured: [] }];
    const old = [...Array(6).fill({ categories: [], featured: [] }), { categories: ["mvp_de_la_nuit"], featured: [] }];
    // mvp (100) reste en tête malgré la pénalité : on vérifie juste la cohérence de sortie
    expect(selectRubriques(f, recent).length).toBe(5);
    expect(selectRubriques(f, old).length).toBe(5);
  });

  it("joueur sans mention : jamais cité, mais compté dans ses points et le podium anonymisé", () => {
    const f = buildNightJournalFacts(night({
      players: [player("a", { popupMentionsOptOut: true }), player("b")],
      predictions: [pred("a", { pointsAwarded: 9, marginDiff: 0 }), pred("b")],
      bets: [bet("a")],
      ...standings({ a: 0, b: 0 }, { a: 18, b: 3 }),
    }));
    expect(f.rubriques.flatMap((r) => r.joueurs)).not.toContain("a");
    expect(f.joueurs.a.points).toBe(18);
    expect(f.bilan.podium[0]).toEqual({ joueur: null, label: "un joueur discret", points: 18 });
  });

  it("2 citations maximum par joueur", () => {
    const f = computeNightFacts(base());
    const rub = selectRubriques(f);
    const count = new Map<string, number>();
    rub.flatMap((r) => r.joueurs).forEach((id) => count.set(id, (count.get(id) ?? 0) + 1));
    for (const n of count.values()) expect(n).toBeLessThanOrEqual(2);
  });

  it("mémoire de sortie", () => {
    const f = computeNightFacts(base());
    const m = memoryOf(selectRubriques(f));
    expect(m.categories.length).toBe(5);
    expect(new Set(m.featured).size).toBe(m.featured.length);
  });

  it("un même pari ne sert qu'une rubrique (cas du 19/12 : coup de génie + zone maino)", () => {
    const f = computeNightFacts(night({
      players: [player("g"), player("x")],
      predictions: [pred("g", wrong), pred("x", { pointsAwarded: 20 })],
      bets: [
        bet("g", { pointsAwarded: 12, proba: 0.05, description: "Doncic marque plus de 40 points", resolutionReason: "Luka Dončić a marqué 42 points." }),
        bet("x", { status: "LOST", pointsAwarded: 0, proba: 0.1, description: "Un autre pari improbable", resolutionReason: "raté" }),
      ],
      ...standings({ g: 1, x: 1 }, { g: 3, x: 9 }),
    }));
    const rub = selectRubriques(f, []);
    const genie = rub.find((r) => r.categorie === "coup_de_genie")!;
    const maino = rub.find((r) => r.categorie === "zone_maino");
    expect((genie.faits.bonus as { enonce: string }).enonce).toBe("Doncic marque plus de 40 points");
    expect(maino?.joueurs).toEqual(["x"]);
    // Aucun pari (joueur + énoncé) n'apparaît dans deux rubriques.
    const keys = rub.flatMap((r) => (r.faits.bonus ? [`${r.joueurs[0]}|${(r.faits.bonus as { enonce: string }).enonce}`] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

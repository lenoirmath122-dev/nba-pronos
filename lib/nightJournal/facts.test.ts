import { describe, expect, it } from "vitest";
import { buildNightJournalFacts, computeNightFacts, rankByTotal } from "./index";
import { bet, fixtureNight, match, night, player, pred, standings } from "./testFixtures";

describe("nuit réelle christmas-2026-12-18", () => {
  const facts = buildNightJournalFacts(fixtureNight("christmas-2026-12-18"));

  it("MVP 22 points, puis 21 et 20", () => {
    expect(facts.bilan.podium.map((p) => p.points)).toEqual([22, 21, 20]);
    const mvp = facts.rubriques.find((r) => r.categorie === "mvp_de_la_nuit")!;
    expect(mvp.joueurs).toEqual(["Joueur 05"]);
    expect(mvp.faits.pointsNuit).toBe(22);
  });

  it("points = points_awarded des pronos + bonus (écart non ajouté en double)", () => {
    // Joueur 05 : 13 (dont 3 d'écart) + 9 de bonus = 22
    const p = facts.joueurs["Joueur 05"];
    expect(p.points).toBe(22);
    expect(p.pronos[0].pointsTotal).toBe(13);
    expect(p.pronos[0].pointsEcart).toBe(3);
    expect(p.pronos.reduce((s, x) => s + x.pointsTotal, 0) + p.bonus.reduce((s, b) => s + b.points, 0)).toBe(22);
  });

  it("11 sur 17 pour PHI, bonus 9 sur 17, prochain match", () => {
    const m = facts.collectif.matchs[0];
    expect(m.choixVainqueur.find((c) => c.abbr === "PHI")).toEqual({ abbr: "PHI", n: 11 });
    expect(m.pronostiqueurs).toBe(17);
    expect(facts.bilan.bonus).toBe("9 sur 17");
    expect(facts.collectif.prochainMatch?.libelle).toContain("Minnesota Timberwolves");
  });

  it("dernier quart 23-23 → rubrique le presque", () => {
    const r = facts.rubriques.find((x) => x.categorie === "le_presque")!;
    expect(r.joueurs).toEqual(["Joueur 08"]);
    expect((r.faits.presque as { detail: string }).detail).toBe("23-23");
  });

  it("premier classement : pas d'évolution, rang après calculé", () => {
    const p = facts.joueurs["Joueur 05"];
    expect(p.premierClassement).toBe(true);
    expect(p.rangAvant).toBeNull();
    expect(p.evolution).toBeNull();
    expect(p.rang).toEqual({ rang: 1, exAequo: false, total: 22 });
  });

  it("scénarios attendus", () => {
    expect(facts.joueurs["Joueur 16"].scenario).toBe("sauve_par_le_bonus");
    expect(facts.joueurs["Joueur 07"].scenario).toBe("bonus_seul");
    expect(facts.joueurs["Joueur 13"].scenario).toBe("aucun_prono");
    expect(facts.joueurs["Joueur 12"].scenario).toBe("zero_point");
    expect(facts.joueurs["Joueur 05"].scenario).toBe("sans_faute");
  });

  it("aucun avertissement bloquant, 5 rubriques max", () => {
    expect(facts.bloque).toBe(false);
    expect(facts.rubriques.length).toBeLessThanOrEqual(5);
  });
});

describe("nuit réelle nba_cup-2026-12-09 (deux matchs)", () => {
  const facts = buildNightJournalFacts(fixtureNight("nba_cup-2026-12-09"));
  it("évolution de rang calculée par le code", () => {
    const p = facts.joueurs["Joueur 03"];
    expect(p.evolution).toBe((p.rangAvant as number) - (p.rang!.rang));
    expect(p.evolution).toBeGreaterThan(0);
  });
  it("l'écart snapshot vs éléments (deux nuits additionnées) est bloquant", () => {
    expect(facts.avertissements.some((w) => w.code === "ecart_total" && w.bloquant)).toBe(true);
    expect(facts.bloque).toBe(true);
  });
});

describe("rangs", () => {
  it("ex aequo : 1, 1, 3", () => {
    const r = rankByTotal([{ playerId: "a", total: 10 }, { playerId: "b", total: 10 }, { playerId: "c", total: 4 }]);
    expect([r.get("a")!.rank, r.get("b")!.rank, r.get("c")!.rank]).toEqual([1, 1, 3]);
    expect(r.get("a")!.tied).toBe(true);
    expect(r.get("c")!.tied).toBe(false);
  });

  it("évolution, retard sur le joueur devant et sur le leader", () => {
    const ids = ["a", "b", "c"];
    const facts = computeNightFacts(night({
      players: ids.map((i) => player(i)),
      predictions: [pred("a", { pointsAwarded: 0, isWinnerCorrect: false, winnerPoints: 0 }), pred("b"), pred("c")],
      ...standings({ a: 10, b: 5, c: 4 }, { b: 3, c: 3 }), // après : a10 b8 c7
    }));
    expect(facts.joueurs.c.rangAvant).toBe(3);
    expect(facts.joueurs.c.rang!.rang).toBe(3);
    expect(facts.joueurs.c.evolution).toBe(0);
    expect(facts.joueurs.c.retardSurDevant).toBe(1);
    expect(facts.joueurs.c.retardSurLeader).toBe(3);
    expect(facts.joueurs.a.retardSurDevant).toBe(0);
  });

  it("gain de places et ex aequo dans la même nuit", () => {
    const facts = computeNightFacts(night({
      players: [player("a"), player("b")],
      predictions: [pred("b", { pointsAwarded: 5 })],
      ...standings({ a: 5, b: 0 }, { b: 5 }), // après : 5 / 5
    }));
    expect(facts.joueurs.b.rangAvant).toBe(2);
    expect(facts.joueurs.b.rang).toEqual({ rang: 1, exAequo: true, total: 5 });
    expect(facts.joueurs.b.evolution).toBe(1);
  });
});

describe("cas particuliers", () => {
  it("brouillons, comptes test et non ACTIVE exclus", () => {
    const facts = computeNightFacts(night({
      players: [player("a"), player("t", { isTest: true }), player("s", { status: "SUSPENDED" })],
      predictions: [pred("a"), pred("a", { matchId: "m1", status: "DRAFT", pointsAwarded: 50 }), pred("t"), pred("s")],
      bets: [bet("a", { status: "DRAFT", pointsAwarded: 20 }), bet("t")],
      ...standings({ a: 0, t: 0, s: 0 }, { a: 3, t: 12, s: 3 }),
    }));
    expect(Object.keys(facts.joueurs)).toEqual(["a"]);
    expect(facts.joueurs.a.points).toBe(3);
    expect(facts.collectif.pronosValides).toBe(1);
  });

  it("bonus de compétition ajouté aux points", () => {
    const facts = computeNightFacts(night({
      players: [player("a")],
      predictions: [pred("a")],
      competitionBonuses: [{ playerId: "a", label: "Combo de Noël", pointsAwarded: 5 }],
      ...standings({ a: 0 }, { a: 8 }),
    }));
    expect(facts.joueurs.a.points).toBe(8);
  });

  it("bonus d'un autre match ou sans match ignoré", () => {
    const facts = computeNightFacts(night({
      players: [player("a")],
      bets: [bet("a", { matchId: null }), bet("a", { matchId: "autre" })],
      ...standings({ a: 0 }, {}),
    }));
    expect(facts.joueurs.a.bonus).toHaveLength(0);
    expect(facts.joueurs.a.scenario).toBe("aucun_prono");
  });

  it("scénarios : écart exact, bon vainqueur, nuit mitigée", () => {
    const facts = computeNightFacts(night({
      matches: [match("m1"), match("m2")],
      players: ["x", "y", "z"].map((i) => player(i)),
      predictions: [
        pred("x", { marginDiff: 0, marginBonusPoints: 3, pointsAwarded: 6 }),
        pred("y"), pred("y", { matchId: "m2" }),
        pred("z"), pred("z", { matchId: "m2", isWinnerCorrect: false, winnerPoints: 0, pointsAwarded: 0 }),
      ],
      ...standings({ x: 0, y: 0, z: 0 }, { x: 6, y: 6, z: 3 }),
    }));
    expect(facts.joueurs.x.scenario).toBe("ecart_exact");
    expect(facts.joueurs.y.scenario).toBe("bon_vainqueur");
    expect(facts.joueurs.z.scenario).toBe("nuit_mitigee");
  });

  it("5 matchs (Christmas Day) : un fait par match, pas d'erreur", () => {
    const ms = ["1", "2", "3", "4", "5"].map((i) => match(`m${i}`));
    const facts = buildNightJournalFacts(night({
      matches: ms,
      players: [player("a"), player("b")],
      predictions: ms.flatMap((m) => [pred("a", { matchId: m.id }), pred("b", { matchId: m.id, predictedWinner: "NYK", isWinnerCorrect: false, winnerPoints: 0, pointsAwarded: 0 })]),
      ...standings({ a: 0, b: 0 }, { a: 15 }),
    }));
    expect(facts.collectif.matchs).toHaveLength(5);
    expect(facts.joueurs.a.points).toBe(15);
    expect(facts.joueurs.a.bonsVainqueurs).toEqual({ bons: 5, total: 5 });
    // Grande nuit (3 matchs et plus) : un récit par match, puis 7 rubriques au plus.
    expect(facts.rubriques.slice(0, 5).map((r) => r.id)).toEqual(["match_1", "match_2", "match_3", "match_4", "match_5"]);
    expect(facts.rubriques.filter((r) => r.categorie !== "le_match").length).toBeLessThanOrEqual(7);
    expect(facts.bloque).toBe(false);
  });
});

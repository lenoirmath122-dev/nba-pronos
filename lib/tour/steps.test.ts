import { describe, expect, it } from "vitest";
import { MARGIN_BONUS_DISPLAY_TIERS, MATCH_WINNER_POINTS } from "@/lib/scoring/engine";
import { baremeRows, hasBracketStep, PLAY_TOUR_STEPS, TOUR_TARGETS, tourStepBody, visibleTourSteps } from "./steps";

describe("PLAY_TOUR_STEPS", () => {
  it("ids uniques (c'est l'id qui est mémorisé pour reprendre)", () => {
    const ids = PLAY_TOUR_STEPS.map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("chaque cible est un repère posé dans l'appli", () => {
    const known = new Set<string>(Object.values(TOUR_TARGETS));
    for (const step of PLAY_TOUR_STEPS) expect(known.has(step.target)).toBe(true);
  });

  it("les étapes dans l'ordre du plan, sur les bonnes pages", () => {
    expect(PLAY_TOUR_STEPS.map((step) => [step.id, step.route])).toEqual([
      ["match-card", "/play"],
      ["match-winner", "/play"],
      ["match-margin", "/play"],
      ["match-bareme", "/play"],
      ["match-validate", "/play"],
      ["match-bet", "/play"],
      ["bracket-entry", "/play"],
      ["tab-results", "/play"],
      ["result-row", "/play/results"],
      ["league-scope", "/play/results"],
      ["tab-bar", "*"],
    ]);
  });

  it("l'onglet Résultats avance en arrivant sur /play/results", () => {
    const step = PLAY_TOUR_STEPS.find((candidate) => candidate.id === "tab-results");
    expect(step?.kind === "action" && step.advanceOnRoute).toBe("/play/results");
  });

  it("démo des ligues et du rang Résultats, texte invité pour la barre d'onglets", () => {
    const byId = Object.fromEntries(PLAY_TOUR_STEPS.map((step) => [step.id, step]));
    expect(byId["league-scope"].optional).toBeFalsy();
    expect(byId["league-scope"].demo).toBe("league");
    expect(byId["result-row"].demo).toBe("result");
    expect(byId["tab-bar"].guestBody).toBeTruthy();
  });

  it("le bracket est facultatif (sauté sans point d'entrée), les étapes du match ont une démo", () => {
    const byId = Object.fromEntries(PLAY_TOUR_STEPS.map((step) => [step.id, step]));
    expect(byId["bracket-entry"].optional).toBe(true);
    for (const id of ["match-card", "match-winner", "match-margin", "match-validate", "match-bet"]) {
      expect(byId[id].demo).toBe("match");
    }
  });

  it("écart : le geste fait apparaître « Suivant » (on peut ajuster plusieurs fois)", () => {
    const margin = PLAY_TOUR_STEPS.find((step) => step.id === "match-margin");
    expect(margin?.kind === "action" && margin.confirmGesture).toBe(true);
    const winner = PLAY_TOUR_STEPS.find((step) => step.id === "match-winner");
    expect(winner?.kind === "action" && winner.confirmGesture).toBeFalsy();
  });

  it("invité : libellé de validation qui annonce la création de compte", () => {
    const validate = PLAY_TOUR_STEPS.find((step) => step.id === "match-validate");
    expect(validate?.kind).toBe("choice");
    if (validate?.kind === "choice") expect(validate.guestPrimaryLabel).toContain("compte");
  });

  it.each([
    ["NBA_CUP", false, 11],
    ["NBA_CUP", true, 11],
    ["PLAYOFFS", false, 11],
    // Playoffs : la page Bracket est réservée aux comptes, l'invité n'a pas l'entrée.
    ["PLAYOFFS", true, 10],
    ["DAILY_MATCH", false, 10],
    ["DAILY_MATCH", true, 10],
    [null, false, 10],
  ] as const)("%s, invité %s : %i étapes", (type, isGuest, count) => {
    const bracketAvailable = hasBracketStep(type, isGuest);
    const steps = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest, hasLeagues: false, bracketAvailable });
    expect(steps).toHaveLength(count);
    expect(steps.some((step) => step.id === "bracket-entry")).toBe(count === 11);
  });
});

describe("barème de la bulle", () => {
  it("tiré du moteur de calcul : vainqueur, chaque palier d'écart, mauvais vainqueur", () => {
    const rows = baremeRows();
    expect(rows[0].value).toBe(`${MATCH_WINNER_POINTS} pts`);
    expect(rows.slice(1, -1)).toEqual(
      MARGIN_BONUS_DISPLAY_TIERS.map((tier) => ({ label: tier.label, value: `+${tier.points}` }))
    );
    expect(rows.at(-1)).toEqual({ label: "Mauvais vainqueur", value: "0 pt" });
  });
});

describe("tourStepBody", () => {
  const byId = Object.fromEntries(PLAY_TOUR_STEPS.map((step) => [step.id, step]));
  const situation = { demo: false, busy: false, isGuest: false, maxBetPoints: 15 };

  it("« Pas de match ouvert » seulement quand la page n'a aucun match", () => {
    const card = byId["match-card"];
    expect(tourStepBody(card, situation)).not.toContain("Pas de match");
    expect(tourStepBody(card, { ...situation, demo: true })).toContain("Pas de match ouvert");
    expect(tourStepBody(card, { ...situation, demo: true, busy: true })).not.toContain("Pas de match");
  });

  it("prono perso : points maximum de la compétition, facultatif, sans pénalité", () => {
    const body = tourStepBody(byId["match-bet"], situation);
    expect(body).toContain("jusqu'à 15 pts");
    expect(body).toContain("facultatif");
    expect(body).toContain("tu ne perds rien");
    expect(tourStepBody(byId["match-bet"], { ...situation, maxBetPoints: 25 })).toContain("25 pts");
  });

  it("Entre amis sans ligue : renvoie à « Inviter un ami », invité compris", () => {
    expect(tourStepBody(byId["league-scope"], { ...situation, demo: true })).toContain("Inviter un ami");
    expect(tourStepBody(byId["league-scope"], { ...situation, demo: true, isGuest: true })).toContain("compte");
  });
});

import { describe, expect, it } from "vitest";
import { PLAY_TOUR_STEPS, TOUR_TARGETS, visibleTourSteps } from "./steps";

describe("PLAY_TOUR_STEPS", () => {
  it("ids uniques (c'est l'id qui est mémorisé pour reprendre)", () => {
    const ids = PLAY_TOUR_STEPS.map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("chaque cible est un repère posé dans l'appli", () => {
    const known = new Set<string>(Object.values(TOUR_TARGETS));
    for (const step of PLAY_TOUR_STEPS) expect(known.has(step.target)).toBe(true);
  });

  it("10 étapes dans l'ordre du plan, sur les bonnes pages", () => {
    expect(PLAY_TOUR_STEPS.map((step) => [step.id, step.route])).toEqual([
      ["match-card", "/play"],
      ["match-winner", "/play"],
      ["match-margin", "/play"],
      ["match-bareme", "/play"],
      ["match-validate", "/play"],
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

  it("ligues facultatives, démo du rang Résultats, texte invité pour la barre d'onglets", () => {
    const byId = Object.fromEntries(PLAY_TOUR_STEPS.map((step) => [step.id, step]));
    expect(byId["league-scope"].optional).toBe(true);
    expect(byId["result-row"].demo).toBe("result");
    expect(byId["tab-bar"].guestBody).toBeTruthy();
  });

  it("le bracket est facultatif (sauté hors NBA Cup), les étapes du match ont une démo", () => {
    const byId = Object.fromEntries(PLAY_TOUR_STEPS.map((step) => [step.id, step]));
    expect(byId["bracket-entry"].optional).toBe(true);
    for (const id of ["match-card", "match-winner", "match-margin", "match-validate"]) {
      expect(byId[id].demo).toBe("match");
    }
  });

  it("écart : le geste fait apparaître « Continuer » (on peut ajuster plusieurs fois)", () => {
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

  it("aucune étape conditionnelle : mêmes étapes pour invités et comptes", () => {
    const guest = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: true, hasLeagues: false, nbaCupActive: false });
    expect(guest).toHaveLength(PLAY_TOUR_STEPS.length);
  });
});

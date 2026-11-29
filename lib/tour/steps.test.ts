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

  it("étapes 1-6 sur /play, dans l'ordre du plan", () => {
    expect(PLAY_TOUR_STEPS.map((step) => step.id)).toEqual([
      "match-card",
      "match-winner",
      "match-margin",
      "match-bareme",
      "match-validate",
      "bracket-entry",
    ]);
    expect(PLAY_TOUR_STEPS.every((step) => step.route === "/play")).toBe(true);
  });

  it("le bracket est facultatif (sauté hors NBA Cup), les étapes du match ont une démo", () => {
    const byId = Object.fromEntries(PLAY_TOUR_STEPS.map((step) => [step.id, step]));
    expect(byId["bracket-entry"].optional).toBe(true);
    for (const id of ["match-card", "match-winner", "match-margin", "match-validate"]) {
      expect(byId[id].demo).toBe(true);
    }
  });

  it("invité : libellé de validation qui annonce la création de compte", () => {
    const validate = PLAY_TOUR_STEPS.find((step) => step.id === "match-validate");
    expect(validate?.kind).toBe("choice");
    if (validate?.kind === "choice") expect(validate.guestPrimaryLabel).toContain("compte");
  });

  it("aucune étape conditionnelle au lot 2 : mêmes étapes pour invités et comptes", () => {
    const guest = visibleTourSteps(PLAY_TOUR_STEPS, { isGuest: true, hasLeagues: false, nbaCupActive: false });
    expect(guest).toHaveLength(PLAY_TOUR_STEPS.length);
  });
});

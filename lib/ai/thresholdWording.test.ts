import { describe, expect, it } from "vitest";
import { applyInclusiveThreshold, thresholdWording } from "./inclusiveThreshold";

describe("thresholdWording", () => {
  it.each([
    ["Tatum marque +25 points", 25, "INCLUSIVE_OVER"],
    ["Tatum marque 25+ points", 25, "INCLUSIVE_OVER"],
    ["Tatum marque 25 points ou plus", 25, "INCLUSIVE_OVER"],
    ["Tatum marque au moins 25 points", 25, "INCLUSIVE_OVER"],
    ["Tatum marque 25 points", 25, "BARE"],
    ["Tatum marque vingt points", 20, "BARE"],
    ["Tatum marque plus de 25 points", 25, "STRICT_OVER"],
    ["Tatum marque + de 25 points", 25, "STRICT_OVER"],
    ["Gobert réussit plus d'un contre", 1, "STRICT_OVER"],
    ["Tatum dépasse les 25 points", 25, "STRICT_OVER"],
    ["Tatum marque plus que 25 points", 25, "STRICT_OVER"],
    ["Tatum + que 25 points", 25, "STRICT_OVER"],
    ["Tatum > 25 points", 25, "STRICT_OVER"],
    ["Tatum fait mieux que 25 points", 25, "STRICT_OVER"],
    ["Tatum dépasse la barre des 25 points", 25, "STRICT_OVER"],
    ["Tatum >= 25 points", 25, "BARE"],
    ["Tatum supérieur ou égal à 25 points", 25, "BARE"],
    ["Tatum < 25 points", 25, "STRICT_UNDER"],
    ["Tatum marque moins de 25 points", 25, "STRICT_UNDER"],
    ["Tatum marque 25 points maximum", 25, "INCLUSIVE_UNDER"],
    ["Tatum prend exactement 8 rebonds", 8, "EXACT"],
    ["Boston gagne 3 quarts-temps sur 4", 3, "BARE"],
    ["Boston gagne 3 sur 4 quarts-temps", 3, "EXACT"],
    ["Boston gagne uniquement 2 quarts-temps", 2, "EXACT"],
    ["Curry marque plus de 3 tirs à 3 points", 3, "STRICT_OVER"],
    ["Curry marque 5 paniers à 3 points", 5, "BARE"],
    ["Curry marque 5 paniers à 3 points", 3, null],
    ["Boston mène dans les 4 quarts-temps", 4, null],
    ["Dallas tire à 40 % à 3 points", 0.4, "BARE"],
    ["Un joueur marque 40 points", 1, null],
    ["Tatum marque plus de 25 points, 12 rebonds et 8 passes", 12, null],
    ["Tatum prend plus de 8 rebonds et Brown au moins 8 rebonds", 8, null],
  ])("%s (%s) → %s", (text, threshold, expected) => {
    expect(thresholdWording(text, threshold)).toBe(expected);
  });
});

describe("seuil corrigé d'après le texte", () => {
  it("« +25 » et « 25 » : 25 suffit, même si l'IA a répondu strict", () => {
    expect(applyInclusiveThreshold(25, "OVER", false, ["pts"], "Tatum marque +25 points")).toBe(24);
    expect(applyInclusiveThreshold(25, "OVER", false, ["pts"], "Tatum marque 25 points")).toBe(24);
  });
  it("« plus de 25 » et « + de 25 » : 25 ne suffit pas, même si l'IA a répondu inclusif", () => {
    expect(applyInclusiveThreshold(25, "OVER", true, ["pts"], "Tatum marque plus de 25 points")).toBe(25);
    expect(applyInclusiveThreshold(25, "OVER", true, ["pts"], "Tatum marque + de 25 points")).toBe(25);
  });
  it("le sens choisi par l'IA n'est jamais inversé", () => {
    expect(applyInclusiveThreshold(25, "UNDER", false, ["pts"], "Tatum ne marque pas 25 points")).toBe(25);
    expect(applyInclusiveThreshold(25, "UNDER", true, ["pts"], "Tatum ne marque pas plus de 25 points")).toBe(26);
  });
});

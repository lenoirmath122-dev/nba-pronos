import { describe, expect, it } from "vitest";
import { bubbleMaxHeight, isOffScreen, isTallTarget, MIN_BUBBLE_HEIGHT, placeBubble, spotlightBox } from "./geometry";

const viewport = { width: 390, height: 844 };

describe("spotlightBox", () => {
  it("ajoute la marge autour de la cible", () => {
    expect(spotlightBox({ top: 100, left: 20, width: 200, height: 50 }, viewport, 6)).toEqual({
      top: 94,
      left: 14,
      width: 212,
      height: 62,
    });
  });

  it("rogne à l'écran une cible qui déborde", () => {
    expect(spotlightBox({ top: -40, left: 0, width: 390, height: 1000 }, viewport, 6)).toEqual({
      top: 0,
      left: 0,
      width: 390,
      height: 844,
    });
  });

  it("cible entièrement hors écran : découpe vide, jamais négative", () => {
    const box = spotlightBox({ top: 2000, left: 0, width: 100, height: 40 }, viewport, 6);
    expect(box.height).toBe(0);
    expect(box.width).toBeGreaterThanOrEqual(0);
  });
});

describe("placeBubble", () => {
  it("cible en haut : bulle en dessous", () => {
    expect(placeBubble({ top: 80, left: 0, width: 390, height: 120 }, viewport, 12)).toEqual({
      side: "below",
      top: 212,
    });
  });

  it("cible en bas (barre d'onglets) : bulle au-dessus", () => {
    expect(placeBubble({ top: 770, left: 0, width: 390, height: 74 }, viewport, 12)).toEqual({
      side: "above",
      bottom: 86,
    });
  });

  it("égalité de place : en dessous", () => {
    expect(placeBubble({ top: 400, left: 0, width: 390, height: 44 }, viewport, 0).side).toBe("below");
  });
});

describe("cible hors de l'écran", () => {
  it("bulle gardée dans l'écran quand la cible est plus bas", () => {
    expect(placeBubble({ top: 1011, left: 0, width: 377, height: 0 }, { width: 377, height: 812 }, 12)).toEqual({
      side: "above",
      bottom: 12,
    });
  });

  it("détecte une cible au-dessus ou en dessous", () => {
    expect(isOffScreen({ top: 1011, height: 600 }, 812)).toBe(true);
    expect(isOffScreen({ top: -700, height: 600 }, 812)).toBe(true);
    expect(isOffScreen({ top: 700, height: 600 }, 812)).toBe(false);
  });
});

describe("cible trop haute pour laisser une place à la bulle", () => {
  it("bulle en bas de l'écran, par-dessus la cible, avec une hauteur utilisable", () => {
    const placement = placeBubble({ top: 110, left: 0, width: 375, height: 600 }, { width: 375, height: 812 }, 12);
    expect(placement).toEqual({ side: "above", bottom: 12 });
    expect(bubbleMaxHeight(placement, { width: 375, height: 812 }, 12)).toBeGreaterThanOrEqual(MIN_BUBBLE_HEIGHT);
  });

  it("carte de match : montrée par le début ; bouton : centré", () => {
    expect(isTallTarget(600, 812)).toBe(true);
    expect(isTallTarget(44, 667)).toBe(false);
  });
});

describe("bubbleMaxHeight", () => {
  it("place restante moins une marge", () => {
    expect(bubbleMaxHeight({ side: "below", top: 212 }, viewport, 12)).toBe(620);
    expect(bubbleMaxHeight({ side: "above", bottom: 86 }, viewport, 12)).toBe(746);
  });

  it("jamais négative", () => {
    expect(bubbleMaxHeight({ side: "below", top: 844 }, viewport, 12)).toBe(0);
  });
});

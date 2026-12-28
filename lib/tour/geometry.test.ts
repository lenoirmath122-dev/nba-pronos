import { describe, expect, it } from "vitest";
import { bubbleMaxHeight, isClipped, isOffScreen, isTallTarget, MIN_BUBBLE_HEIGHT, placeBubble, spotlightBox,
  BUBBLE_GAP,
  SPOTLIGHT_PADDING,
  clipSpot,
  scrollDelta,
} from "./geometry";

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

describe("clavier ouvert (zone visible réduite)", () => {
  const open = { width: 375, height: 667, visibleTop: 0, visibleHeight: 360 };

  it("bulle au-dessus de la cible, jamais sous le clavier", () => {
    const spot = { top: 200, left: 0, width: 375, height: 120 };
    const placement = placeBubble(spot, open);
    expect(placement).toEqual({ side: "above", bottom: 479 });
    expect(bubbleMaxHeight(placement, open)).toBe(176);
  });

  it("aucune place : bulle au ras du clavier", () => {
    expect(placeBubble({ top: 60, left: 0, width: 375, height: 240 }, open)).toEqual({ side: "above", bottom: 319 });
  });

  it("zone visible égale à l'écran : même placement qu'avant", () => {
    const spot = { top: 100, left: 0, width: 375, height: 100 };
    expect(placeBubble(spot, { width: 375, height: 812, visibleTop: 0, visibleHeight: 812 })).toEqual(
      placeBubble(spot, { width: 375, height: 812 })
    );
  });
});

describe("cible rognée par un bord", () => {
  it("rognée en haut ou en bas, pas quand elle est entière ou plus haute que l'écran", () => {
    expect(isClipped({ top: -8, height: 44 }, 568)).toBe(true);
    expect(isClipped({ top: 540, height: 44 }, 568)).toBe(true);
    expect(isClipped({ top: 8, height: 44 }, 568)).toBe(false);
    expect(isClipped({ top: -8, height: 700 }, 568)).toBe(false);
  });
});

describe("scrollDelta", () => {
  const area = { safeBottom: 470, screenBottom: 568, bubbleHeight: 240 };
  const place = (height: number, extra: Partial<typeof area> & { alignStart?: boolean } = {}) =>
    800 - scrollDelta({ top: 800, height }, { ...area, ...extra });

  it("laisse la cible et la bulle entières, centrées à deux", () => {
    const top = place(100);
    expect(top).toBeGreaterThanOrEqual(SPOTLIGHT_PADDING);
    expect(top + 100 + SPOTLIGHT_PADDING + BUBBLE_GAP * 2 + 240).toBeLessThanOrEqual(568);
  });

  it("garde la cible au-dessus du bandeau et de la barre du bas", () => {
    expect(place(200, { screenBottom: 2000 }) + 200).toBeLessThanOrEqual(470);
  });

  it("montre le début d'une cible trop haute", () => {
    expect(place(750)).toBe(SPOTLIGHT_PADDING);
    expect(place(300, { alignStart: true })).toBe(SPOTLIGHT_PADDING);
  });

  it("arrête la découpe avant la limite", () => {
    const spot = { top: 0, left: 0, width: 10, height: 700 };
    expect(clipSpot(spot, 470).height).toBe(470);
    expect(clipSpot(spot, 900)).toBe(spot);
  });
});

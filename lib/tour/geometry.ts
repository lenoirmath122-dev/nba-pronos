// Géométrie pure du guide : découpe autour de la cible et place de la bulle.
// Séparée du composant pour être testée sans DOM.

export type Box = { top: number; left: number; width: number; height: number };
export type Viewport = { width: number; height: number };

/** Marge autour de la cible éclairée (px). */
export const SPOTLIGHT_PADDING = 6;
/** Écart entre la découpe et la bulle (px). */
export const BUBBLE_GAP = 12;

/** Découpe = cible + marge, rognée à l'écran (une cible plus haute que l'écran ne déborde pas). */
export function spotlightBox(target: Box, viewport: Viewport, padding = SPOTLIGHT_PADDING): Box {
  const left = Math.max(0, target.left - padding);
  const top = Math.max(0, target.top - padding);
  const right = Math.min(viewport.width, target.left + target.width + padding);
  const bottom = Math.min(viewport.height, target.top + target.height + padding);
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

export type BubblePlacement =
  /** `top` = distance depuis le haut de l'écran. */
  | { side: "below"; top: number }
  /** `bottom` = distance depuis le bas de l'écran (la bulle pousse vers le haut). */
  | { side: "above"; bottom: number };

/**
 * Bulle en dessous de la découpe si la place y est au moins égale à celle du
 * dessus, sinon au-dessus. Sa hauteur réelle n'est pas connue ici : le CSS
 * limite sa hauteur à la place disponible.
 */
export function placeBubble(spot: Box, viewport: Viewport, gap = BUBBLE_GAP): BubblePlacement {
  const spaceAbove = spot.top;
  const spaceBelow = viewport.height - (spot.top + spot.height);
  if (spaceBelow >= spaceAbove) {
    return { side: "below", top: Math.min(viewport.height, spot.top + spot.height + gap) };
  }
  return { side: "above", bottom: Math.min(viewport.height, viewport.height - spot.top + gap) };
}

/** Place disponible pour la bulle (px), pour limiter sa hauteur. */
export function bubbleMaxHeight(placement: BubblePlacement, viewport: Viewport, margin = BUBBLE_GAP): number {
  const offset = placement.side === "below" ? placement.top : placement.bottom;
  return Math.max(0, viewport.height - offset - margin);
}

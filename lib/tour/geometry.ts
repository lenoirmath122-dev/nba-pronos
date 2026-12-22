// Géométrie pure du guide : découpe autour de la cible et place de la bulle.
// Séparée du composant pour être testée sans DOM.

export type Box = { top: number; left: number; width: number; height: number };
export type Viewport = { width: number; height: number };

/** Marge autour de la cible éclairée (px). */
export const SPOTLIGHT_PADDING = 6;
/** Écart entre la découpe et la bulle (px). */
export const BUBBLE_GAP = 12;
/** Hauteur sous laquelle la bulle (texte + boutons) n'est plus utilisable (px). */
export const MIN_BUBBLE_HEIGHT = 240;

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
 * Cible trop haute pour laisser une place utilisable (carte de match sur
 * mobile) : bulle en bas de l'écran, par-dessus la cible.
 */
export function placeBubble(spot: Box, viewport: Viewport, gap = BUBBLE_GAP): BubblePlacement {
  const spaceAbove = spot.top;
  const spaceBelow = viewport.height - (spot.top + spot.height);
  if (Math.max(spaceAbove, spaceBelow) - gap * 2 < MIN_BUBBLE_HEIGHT) return { side: "above", bottom: gap };
  if (spaceBelow >= spaceAbove) {
    return { side: "below", top: Math.min(viewport.height, spot.top + spot.height + gap) };
  }
  // Cible sous l'écran (défilement pas fini) : la bulle reste visible, jamais plus bas que le bord.
  return { side: "above", bottom: Math.max(gap, Math.min(viewport.height, viewport.height - spot.top + gap)) };
}

/** Cible entièrement hors de l'écran (au-dessus ou en dessous). */
export function isOffScreen(target: { top: number; height: number }, viewportHeight: number): boolean {
  return target.top + target.height <= 0 || target.top >= viewportHeight;
}

/** Cible trop haute pour être centrée avec la bulle à côté : on montre son début. */
export function isTallTarget(targetHeight: number, viewportHeight: number): boolean {
  return (viewportHeight - targetHeight) / 2 - SPOTLIGHT_PADDING - BUBBLE_GAP * 2 < MIN_BUBBLE_HEIGHT;
}

/** Place disponible pour la bulle (px), pour limiter sa hauteur. */
export function bubbleMaxHeight(placement: BubblePlacement, viewport: Viewport, margin = BUBBLE_GAP): number {
  const offset = placement.side === "below" ? placement.top : placement.bottom;
  return Math.max(0, viewport.height - offset - margin);
}

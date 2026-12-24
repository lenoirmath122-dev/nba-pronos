// Géométrie pure du guide : découpe autour de la cible et place de la bulle.
// Séparée du composant pour être testée sans DOM.

export type Box = { top: number; left: number; width: number; height: number };
export type Viewport = {
  width: number;
  height: number;
  /** Zone réellement visible (visualViewport) : réduite quand le clavier est ouvert. */
  visibleTop?: number;
  visibleHeight?: number;
};

/** Marge autour de la cible éclairée (px). */
export const SPOTLIGHT_PADDING = 6;
/** Écart entre la découpe et la bulle (px). */
export const BUBBLE_GAP = 12;
/** Hauteur sous laquelle la bulle (texte + boutons) n'est plus utilisable (px). */
export const MIN_BUBBLE_HEIGHT = 240;
/** Clavier ouvert : on préfère une bulle basse (à faire défiler) à une cible masquée. */
export const KEYBOARD_MIN_BUBBLE_HEIGHT = 96;
/** Réduction de la zone visible au-delà de laquelle le clavier est ouvert (px). */
const KEYBOARD_THRESHOLD = 100;

function visibleArea(viewport: Viewport): { top: number; bottom: number; keyboard: boolean } {
  const top = viewport.visibleTop ?? 0;
  const height = viewport.visibleHeight ?? viewport.height;
  return { top, bottom: top + height, keyboard: viewport.height - height > KEYBOARD_THRESHOLD };
}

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
  const visible = visibleArea(viewport);
  // Distance entre le bas de l'écran et le bas de la zone visible (clavier).
  const hidden = Math.max(0, viewport.height - visible.bottom);
  const spaceAbove = spot.top - visible.top;
  const spaceBelow = visible.bottom - (spot.top + spot.height);
  const minHeight = visible.keyboard ? KEYBOARD_MIN_BUBBLE_HEIGHT : MIN_BUBBLE_HEIGHT;
  if (Math.max(spaceAbove, spaceBelow) - gap * 2 < minHeight) return { side: "above", bottom: hidden + gap };
  if (spaceBelow >= spaceAbove) {
    return { side: "below", top: Math.max(visible.top + gap, Math.min(visible.bottom, spot.top + spot.height + gap)) };
  }
  // Cible sous l'écran (défilement pas fini) : la bulle reste visible, jamais plus bas que le bord.
  const bottom = viewport.height - spot.top + gap;
  return { side: "above", bottom: Math.max(hidden + gap, Math.min(viewport.height - visible.top, bottom)) };
}

/** Cible entièrement hors de l'écran (au-dessus ou en dessous). */
export function isOffScreen(target: { top: number; height: number }, viewportHeight: number): boolean {
  return target.top + target.height <= 0 || target.top >= viewportHeight;
}

/** Cible qui dépasse d'un bord alors qu'elle tiendrait entière dans l'écran. */
export function isClipped(target: { top: number; height: number }, viewportHeight: number): boolean {
  return target.height <= viewportHeight && (target.top < 0 || target.top + target.height > viewportHeight);
}

/** Cible trop haute pour être centrée avec la bulle à côté : on montre son début. */
export function isTallTarget(targetHeight: number, viewportHeight: number): boolean {
  return (viewportHeight - targetHeight) / 2 - SPOTLIGHT_PADDING - BUBBLE_GAP * 2 < MIN_BUBBLE_HEIGHT;
}

/**
 * Défilement (px, positif = la page monte) qui amène la cible entière dans la
 * zone libre : sous le haut de l'écran, au-dessus de `safeBottom` (bandeau des
 * scores, barre du bas), avec la bulle en dessous quand elle tient. La bulle,
 * elle, peut descendre jusqu'au bas de l'écran. Cible trop haute : son début.
 */
export function scrollDelta(
  target: { top: number; height: number },
  area: { safeBottom: number; screenBottom: number; bubbleHeight: number; alignStart?: boolean }
): number {
  const padding = SPOTLIGHT_PADDING;
  const spot = target.height + padding * 2;
  const pair = spot + BUBBLE_GAP * 2 + area.bubbleHeight;
  const fits = spot <= area.safeBottom && pair <= area.screenBottom;
  let top = padding;
  if (fits && !area.alignStart) {
    top += Math.max(0, Math.min((area.screenBottom - pair) / 2, area.safeBottom - spot));
  }
  return Math.round(target.top - top);
}

/** Découpe arrêtée avant `limit` (bandeau des scores, barre du bas, bulle posée dessus). */
export function clipSpot(spot: Box, limit: number): Box {
  if (limit <= spot.top || limit >= spot.top + spot.height) return spot;
  return { ...spot, height: limit - spot.top };
}

/** Place disponible pour la bulle (px), pour limiter sa hauteur. */
export function bubbleMaxHeight(placement: BubblePlacement, viewport: Viewport, margin = BUBBLE_GAP): number {
  const visible = visibleArea(viewport);
  const room =
    placement.side === "below"
      ? visible.bottom - placement.top
      : viewport.height - placement.bottom - visible.top;
  return Math.max(0, room - margin);
}

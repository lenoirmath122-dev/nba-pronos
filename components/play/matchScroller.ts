// Défilement vers une carte de match rangée dans la ligne de sa nuit
// (MatchDayGroup). Partagé par les pastilles, « Tout valider », les liens
// `#match-…` et le guide : une carte peut être hors écran sur le côté.

export const MATCH_SCROLLER_SELECTOR = "[data-match-scroller]";

export function motionBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/** Amène la carte au début de sa ligne. Ne touche pas au défilement vertical. */
export function alignInScroller(element: Element, behavior: ScrollBehavior): void {
  const scroller = element.closest<HTMLElement>(MATCH_SCROLLER_SELECTOR);
  const card = element.closest('[id^="match-"]');
  if (!scroller || !card) return;
  const padding = parseFloat(getComputedStyle(scroller).paddingLeft) || 0;
  const delta = card.getBoundingClientRect().left - scroller.getBoundingClientRect().left - padding;
  if (Math.abs(delta) >= 1) scroller.scrollBy({ left: delta, behavior });
}

/** Carte entière à l'écran : section repliée ouverte, ligne calée, page défilée. */
export function revealMatchCard(card: HTMLElement, block: ScrollLogicalPosition, behavior: ScrollBehavior): void {
  card.closest("details:not([open])")?.setAttribute("open", "");
  // La ligne d'abord et d'un coup : deux défilements doux s'interrompent l'un l'autre.
  alignInScroller(card, "auto");
  card.scrollIntoView({ block, inline: "nearest", behavior });
}

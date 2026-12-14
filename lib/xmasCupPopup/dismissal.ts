import type { XmasCupPopupAudience } from "./eligibility";

// Masquage de la popup Christmas Cup, côté client uniquement (aucune migration) :
// - bouton principal : localStorage, définitif pour cette audience ;
// - « Plus tard » : localStorage, jusqu'à demain minuit (Paris) ;
// - croix, fond, Échap : sessionStorage, pour cette visite seulement.
// Clés distinctes visiteur / connecté : un visiteur inscrit la revoit en version connectée.

/** Coupe-circuit e2e (e2e/fixtures.ts), comme les autres popups. */
export const XMAS_CUP_POPUP_DISABLED_KEY = "xmas-cup-popup:disabled";

export function doneStorageKey(audience: XmasCupPopupAudience): string {
  return `xmas-cup-popup:${audience}:done`;
}

export function snoozeStorageKey(audience: XmasCupPopupAudience): string {
  return `xmas-cup-popup:${audience}:snoozed-until`;
}

export function closedStorageKey(audience: XmasCupPopupAudience): string {
  return `xmas-cup-popup:${audience}:closed`;
}

export function isXmasCupPopupHidden(input: {
  disabled: boolean;
  done: boolean;
  snoozedUntil: string | null;
  closedThisSession: boolean;
  nowMs: number;
}): boolean {
  if (input.disabled || input.done || input.closedThisSession) return true;
  const until = Number(input.snoozedUntil);
  return input.snoozedUntil !== null && Number.isFinite(until) && until > input.nowMs;
}

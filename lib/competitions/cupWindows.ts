import type { CupRoundWindows } from "./settings";

// Fenêtres par tour de la NBA Cup (jours NY) : un match hors fenêtre ne peut pas
// être celui de la phase (ex. un match de saison régulière entre les mêmes
// équipes). Utilisé par la synchro calendrier pour ne jamais rattacher un tel
// match à une série de Cup. Les jours viennent des réglages de la compétition
// (./settings.ts).

/** `nyDay` : jour NY du match (YYYY-MM-DD). Tour inconnu → autorisé. */
export function cupRoundAllowsDay(
  round: string | null | undefined,
  nyDay: string,
  windows: CupRoundWindows,
): boolean {
  if (!round) return true;
  const window = windows[round];
  return window ? window.includes(nyDay) : true;
}

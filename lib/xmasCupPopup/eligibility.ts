import type { CompetitionType } from "@/lib/competitions/types";

// Popup « Christmas Cup » (chantier du 14/12/2026,
// Cadrage/Suivi/chantiers/CHANTIER_POPUP_CHRISTMAS_CUP.md) : règle d'affichage
// PURE, testée sans base. La requête (lib/queries/xmasCupPopup.ts) ne fait que
// lire les lignes et déléguer ici.
//
// Période : compétition DAILY_MATCH active qui a la série du 25 (Combo de Noël),
// jusqu'au coup d'envoi du dernier match du 25. Aucun interrupteur admin.

export type XmasCupPopupAudience = "user" | "guest";

export type XmasCupPopupState = {
  audience: XmasCupPopupAudience;
  /** Fin de la popup (ISO) : dernier coup d'envoi du 25 (ou repli). */
  endsAt: string;
};

/** Repli si la série du 25 n'a encore aucun match : 26/12/2026 05:00 Paris (04:00 UTC). */
export const XMAS_CUP_POPUP_FALLBACK_END = "2026-12-26T04:00:00.000Z";

export type XmasCupPopupInput = {
  competitionType: CompetitionType | null;
  /** La série DAILY `slot_index = 20261225` existe dans la compétition. */
  hasXmasSeries: boolean;
  /** `scheduled_at` des matchs de cette série (ISO, null ignorés). */
  xmasMatchTimes: readonly (string | null)[];
  /** true = connecté, false = visiteur. */
  authenticated: boolean;
  nowMs: number;
};

/** Dernier coup d'envoi du 25, sinon le repli. */
export function xmasCupPopupEnd(xmasMatchTimes: readonly (string | null)[]): string {
  let max = Number.NEGATIVE_INFINITY;
  for (const iso of xmasMatchTimes) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms > max) max = ms;
  }
  return Number.isFinite(max) ? new Date(max).toISOString() : XMAS_CUP_POPUP_FALLBACK_END;
}

export function resolveXmasCupPopup(input: XmasCupPopupInput): XmasCupPopupState | null {
  if (input.competitionType !== "DAILY_MATCH" || !input.hasXmasSeries) return null;
  const endsAt = xmasCupPopupEnd(input.xmasMatchTimes);
  if (Date.parse(endsAt) <= input.nowMs) return null;
  return { audience: input.authenticated ? "user" : "guest", endsAt };
}

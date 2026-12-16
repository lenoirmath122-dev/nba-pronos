// Files de paris traitées une carte à la fois (CHANTIER_REFONTE_ADMIN, lot 3).
// `pos` = rang de la carte affichée : après une décision, la file se décale et
// le même rang montre le pari suivant ; « Passer » avance d'un rang.

export function parsePos(value: unknown): number {
  const pos = Number(value);
  return Number.isInteger(pos) && pos > 0 ? pos : 0;
}

/** Le pari désigné par `betId` (lien de notification, erreur d'action) sinon
 *  celui au rang `pos`, en revenant au début après le dernier. */
export function pickQueueIndex(betIds: string[], betId: string | undefined, pos: number): number {
  const found = betId ? betIds.indexOf(betId) : -1;
  if (found >= 0) return found;
  return betIds.length === 0 ? 0 : pos % betIds.length;
}

export function queueUrl(path: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== 0) query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

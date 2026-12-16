// Alertes admin « un pari t'attend » (Lot 1, chantier refonte admin) : logique
// pure (textes, anti-répétition, comptage). Les lectures et l'envoi sont dans
// notify.ts.

export type AdminAlertPush = { title: string; body: string; url: string; tag: string };

const plural = (n: number) => (n > 1 ? "paris" : "pari");

/** `total` : tous les paris SUBMITTED de la compétition active. */
export function buildValidationPush(total: number, betId: string): AdminAlertPush {
  return {
    title: "Pari à valider 📝",
    body: `${total} ${plural(total)} à valider.`,
    url: `/admin/validation?betId=${betId}`,
    tag: "admin-validation",
  };
}

export function buildResolutionPush(total: number): AdminAlertPush {
  return {
    title: "Pari à résoudre ⚖️",
    body: `${total} ${plural(total)} à résoudre.`,
    url: "/admin/resolution",
    tag: "admin-resolution",
  };
}

/** Anti-répétition : on ne prévient que si le total dépasse le dernier total
 *  notifié ; on réécrit dès qu'il a changé (à la baisse compris). */
export function decideAlert(lastTotal: number, total: number): { notify: boolean; store: boolean } {
  return { notify: total > lastTotal, store: total !== lastTotal };
}

export type ResolvableBet = {
  scope: "MATCH" | "SERIES";
  series_id: string;
  match_id: string | null;
  is_calculable: boolean | null;
};

/** Paris validés que rien ne résoudra tout seul et dont le match (ou la série)
 *  est terminé. `is_calculable` vide compte comme non calculable. */
export function countBetsToResolve(
  bets: ResolvableBet[],
  finishedMatchIds: ReadonlySet<string>,
  finishedSeriesIds: ReadonlySet<string>,
): number {
  return bets.filter(
    (bet) =>
      bet.is_calculable !== true &&
      (bet.scope === "MATCH" ? finishedMatchIds.has(bet.match_id ?? "") : finishedSeriesIds.has(bet.series_id)),
  ).length;
}

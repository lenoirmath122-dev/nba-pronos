// Combo de Noël (Christmas Cup, lot 2) — calcul PUR, sans accès base.
//
// Règle (décidée le 14/12/2026) : multiplicateur sur les points des pronos du
// 25/12 (vainqueur + écart ; jamais les paris perso) selon le nombre de bons
// vainqueurs parmi les matchs du 25 que le joueur a pronostiqués (pas besoin
// d'avoir joué les 5) : 3 bons -> x1,25 ; 4 -> x1,5 ; 5 -> x2.
// Bonus = (multiplicateur − 1) × points des pronos du 25, arrondi à l'entier.

/** Série DAILY du 25/12/2026 : slot_index = YYYYMMDD (clé de jour partout). */
export const XMAS_COMBO_SLOT_INDEX = 20261225;
export const XMAS_COMBO_KIND = "XMAS_COMBO";

/** Nombre de bons vainqueurs -> multiplicateur (en dessous du premier palier : x1, pas de bonus). */
export const XMAS_COMBO_TIERS: readonly { goodWinners: number; multiplier: number }[] = [
  { goodWinners: 5, multiplier: 2 },
  { goodWinners: 4, multiplier: 1.5 },
  { goodWinners: 3, multiplier: 1.25 },
];

export type XmasMatch = { id: string; status: string };

export type XmasPrediction = {
  userId: string;
  matchId: string;
  isWinnerCorrect: boolean | null;
  /** winner_points + margin_bonus_points (colonne générée points_awarded). */
  pointsAwarded: number | null;
};

export type XmasComboResult = {
  userId: string;
  goodWinners: number;
  multiplier: number;
  /** Points des pronos du 25 (avant bonus). */
  basePoints: number;
  /** Bonus en points entiers. */
  points: number;
};

export function xmasMultiplier(goodWinners: number): number {
  return XMAS_COMBO_TIERS.find((tier) => goodWinners >= tier.goodWinners)?.multiplier ?? 1;
}

/** Tous les matchs du 25 sont réglés (terminés, ou annulés : neutralisés à 0)
 *  et au moins un est terminé. Un match reporté ou en cours bloque le calcul. */
export function isXmasComboReady(matches: readonly XmasMatch[]): boolean {
  if (matches.length === 0) return false;
  if (!matches.every((match) => match.status === "FINISHED" || match.status === "CANCELLED")) return false;
  return matches.some((match) => match.status === "FINISHED");
}

/** Joueurs ayant un bonus > 0. Un match annulé ne compte jamais (ni bon
 *  vainqueur, ni points) ; les points suivent la colonne points_awarded déjà
 *  scorée par le moteur, donc une correction admin est reprise au recalcul.
 *  Retourne null tant que les matchs ne sont pas tous réglés. */
export function computeXmasCombo(
  matches: readonly XmasMatch[],
  predictions: readonly XmasPrediction[]
): XmasComboResult[] | null {
  if (!isXmasComboReady(matches)) return null;
  const finished = new Set(matches.filter((match) => match.status === "FINISHED").map((match) => match.id));

  const byUser = new Map<string, { goodWinners: number; basePoints: number }>();
  for (const prediction of predictions) {
    if (!finished.has(prediction.matchId)) continue;
    const entry = byUser.get(prediction.userId) ?? { goodWinners: 0, basePoints: 0 };
    if (prediction.isWinnerCorrect === true) entry.goodWinners += 1;
    entry.basePoints += prediction.pointsAwarded ?? 0;
    byUser.set(prediction.userId, entry);
  }

  const results: XmasComboResult[] = [];
  for (const [userId, { goodWinners, basePoints }] of byUser) {
    const multiplier = xmasMultiplier(goodWinners);
    const points = Math.round((multiplier - 1) * basePoints);
    if (multiplier > 1 && points > 0) results.push({ userId, goodWinners, multiplier, basePoints, points });
  }
  return results.sort((a, b) => b.points - a.points || a.userId.localeCompare(b.userId));
}

/** « x1,5 » : virgule française, sans zéro inutile. */
export function formatMultiplier(multiplier: number): string {
  return `x${String(multiplier).replace(".", ",")}`;
}

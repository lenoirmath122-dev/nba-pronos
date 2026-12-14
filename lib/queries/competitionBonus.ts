import type { SupabaseClient } from "@supabase/supabase-js";
import { XMAS_COMBO_KIND } from "@/lib/scoring/xmasCombo";

// Lecture du Combo de Noël d'un joueur (table competition_bonuses, RLS : le
// joueur lit le sien). Tolérant : si la table n'existe pas encore (migration
// non poussée) ou en cas d'erreur, renvoie null — l'écran s'affiche sans la
// ligne plutôt que de casser.

export type XmasComboView = {
  /** Bonus en points (déjà inclus dans le total du classement). */
  points: number;
  goodWinners: number;
  multiplier: number;
  /** Points des pronos du 25/12 avant bonus. */
  basePoints: number;
  /** Date de calcul (ISO) : sert à rattacher la ligne à un récap. */
  createdAt: string;
};

type BonusRow = { points: number; detail: Record<string, unknown> | null; created_at: string };

export function toXmasComboView(row: BonusRow): XmasComboView {
  const detail = row.detail ?? {};
  return {
    points: row.points,
    goodWinners: Number(detail.goodWinners ?? 0),
    multiplier: Number(detail.multiplier ?? 1),
    basePoints: Number(detail.basePoints ?? 0),
    createdAt: row.created_at,
  };
}

export async function getMyXmasCombo(
  supabase: SupabaseClient,
  competitionId: string,
  userId: string | null
): Promise<XmasComboView | null> {
  if (!userId) return null;
  const { data, error } = await supabase
    .from("competition_bonuses")
    .select("points, detail, created_at")
    .eq("competition_id", competitionId)
    .eq("user_id", userId)
    .eq("kind", XMAS_COMBO_KIND)
    .maybeSingle<BonusRow>();
  if (error || !data) return null;
  return toXmasComboView(data);
}

/** Le combo est rattaché au récap dont la fenêtre contient son calcul (fin du
 *  dernier match du 25/12) ; une relance admin tardive ne le déplace pas. */
export function comboInPeriod(combo: XmasComboView | null, period: { startIso: string; endIso: string }): XmasComboView | null {
  if (!combo) return null;
  const at = Date.parse(combo.createdAt);
  return at >= Date.parse(period.startIso) && at < Date.parse(period.endIso) ? combo : null;
}

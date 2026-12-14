import { getServiceClient } from "@/lib/supabase/service";
import {
  computeXmasCombo,
  isXmasComboReady,
  XMAS_COMBO_KIND,
  XMAS_COMBO_SLOT_INDEX,
  type XmasMatch,
  type XmasPrediction,
} from "@/lib/scoring/xmasCombo";

// Écriture IDEMPOTENTE du Combo de Noël (competition_bonuses). Contexte
// système (service_role), appelée par recomputeMatch quand un match de la
// série du 25/12 est scoré, et par le bouton admin (secours / après
// correction d'un score). Rejouable sans double comptage : upsert sur
// (competition_id, user_id, kind), et suppression des lignes devenues
// caduques (un joueur repassé sous le palier après correction).

export type XmasComboSyncResult =
  | { state: "no_series" } // pas de série du 25/12 dans cette compétition
  | { state: "not_ready"; pending: number } // des matchs ne sont pas réglés
  | { state: "computed"; players: number; totalPoints: number; removed: number };

const PAGE = 1000;

async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/** Calcule et écrit le combo d'UNE compétition (série DAILY du 25/12). */
export async function syncXmasComboForCompetition(competitionId: string): Promise<XmasComboSyncResult> {
  const supabase = getServiceClient();

  const { data: series, error: seriesError } = await supabase
    .from("series")
    .select("id")
    .eq("competition_id", competitionId)
    .eq("round", "DAILY")
    .eq("slot_index", XMAS_COMBO_SLOT_INDEX)
    .maybeSingle<{ id: string }>();
  if (seriesError) throw new Error(`Combo de Noël (série) : ${seriesError.message}`);
  if (!series) return { state: "no_series" };

  const { data: matchRows, error: matchError } = await supabase.from("matches").select("id, status").eq("series_id", series.id);
  if (matchError) throw new Error(`Combo de Noël (matchs) : ${matchError.message}`);
  const matches = (matchRows ?? []) as XmasMatch[];
  if (!isXmasComboReady(matches)) {
    return { state: "not_ready", pending: matches.filter((m) => m.status !== "FINISHED" && m.status !== "CANCELLED").length };
  }

  const matchIds = matches.map((m) => m.id);
  const predictionRows = await fetchAll<{ user_id: string; match_id: string; is_winner_correct: boolean | null; points_awarded: number | null }>(
    (from, to) =>
      supabase
        .from("match_predictions")
        .select("user_id, match_id, is_winner_correct, points_awarded")
        .in("match_id", matchIds)
        .order("id")
        .range(from, to)
  );
  const predictions: XmasPrediction[] = predictionRows.map((row) => ({
    userId: row.user_id,
    matchId: row.match_id,
    isWinnerCorrect: row.is_winner_correct,
    pointsAwarded: row.points_awarded,
  }));

  const results = computeXmasCombo(matches, predictions) ?? [];
  const now = new Date().toISOString();

  if (results.length > 0) {
    const { error } = await supabase.from("competition_bonuses").upsert(
      results.map((r) => ({
        competition_id: competitionId,
        user_id: r.userId,
        kind: XMAS_COMBO_KIND,
        points: r.points,
        detail: { goodWinners: r.goodWinners, multiplier: r.multiplier, basePoints: r.basePoints },
        updated_at: now,
      })),
      { onConflict: "competition_id,user_id,kind" }
    );
    if (error) throw new Error(`Combo de Noël (écriture) : ${error.message}`);
  }

  // Lignes caduques (correction de score : le joueur n'atteint plus le palier).
  const keep = new Set(results.map((r) => r.userId));
  const existing = await fetchAll<{ user_id: string }>((from, to) =>
    supabase
      .from("competition_bonuses")
      .select("user_id")
      .eq("competition_id", competitionId)
      .eq("kind", XMAS_COMBO_KIND)
      .order("user_id")
      .range(from, to)
  );
  const stale = existing.map((row) => row.user_id).filter((id) => !keep.has(id));
  for (let i = 0; i < stale.length; i += 100) {
    const { error } = await supabase
      .from("competition_bonuses")
      .delete()
      .eq("competition_id", competitionId)
      .eq("kind", XMAS_COMBO_KIND)
      .in("user_id", stale.slice(i, i + 100));
    if (error) throw new Error(`Combo de Noël (nettoyage) : ${error.message}`);
  }

  return { state: "computed", players: results.length, totalPoints: results.reduce((s, r) => s + r.points, 0), removed: stale.length };
}

/** Appelée après le scoring d'un match : ne fait quelque chose que si ce match
 *  appartient à la série du 25/12. N'échoue jamais (le scoring des pronos est
 *  déjà écrit ; le bouton admin rejoue le combo au besoin). */
export async function syncXmasComboAfterMatch(matchId: string): Promise<void> {
  try {
    const supabase = getServiceClient();
    const { data: match } = await supabase.from("matches").select("series_id, competition_id").eq("id", matchId).maybeSingle<{ series_id: string; competition_id: string }>();
    if (!match) return;
    const { data: series } = await supabase.from("series").select("slot_index, round").eq("id", match.series_id).maybeSingle<{ slot_index: number; round: string }>();
    if (!series || series.round !== "DAILY" || series.slot_index !== XMAS_COMBO_SLOT_INDEX) return;
    await syncXmasComboForCompetition(match.competition_id);
  } catch (error) {
    console.error("Combo de Noël : calcul automatique échoué (bouton admin en secours)", error instanceof Error ? error.message : error);
  }
}

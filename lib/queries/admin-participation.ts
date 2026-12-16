import { ELIGIBLE_PLAYER } from "@/lib/admin/eligiblePlayers";
import { fetchAll } from "@/lib/admin/fetchAll";
import type { getServerClient } from "@/lib/supabase/server";

// Participation par match, en deux chiffres (la Christmas Cup compte les
// deux) : joueurs éligibles avec un prono de match validé, joueurs éligibles
// avec au moins un pari perso sur le match (et le nombre de paris). Session
// admin : la RLS (is_admin()) donne accès à toutes les lignes.

type SupabaseServerClient = Awaited<ReturnType<typeof getServerClient>>;

/** Un pari brouillon, refusé ou annulé ne compte pas comme participation. */
export const COUNTED_BET_STATUSES = ["SUBMITTED", "VALIDATED", "WON", "LOST"];

export type MatchParticipation = {
  predictors: number;
  bettors: number;
  bets: number;
  pendingBets: number;
};

export async function getEligiblePlayerIds(supabase: SupabaseServerClient): Promise<Set<string>> {
  const rows = await fetchAll<{ id: string }>((from, to) =>
    supabase.from("users").select("id").match(ELIGIBLE_PLAYER).order("id").range(from, to)
  );
  return new Set(rows.map((row) => row.id));
}

export async function getMatchParticipation(
  supabase: SupabaseServerClient,
  matchIds: string[],
  eligibleIds: Set<string>
): Promise<Map<string, MatchParticipation>> {
  const result = new Map<string, MatchParticipation>(
    matchIds.map((id) => [id, { predictors: 0, bettors: 0, bets: 0, pendingBets: 0 }])
  );
  if (matchIds.length === 0) return result;

  const [predictions, bets] = await Promise.all([
    fetchAll<{ match_id: string; user_id: string }>((from, to) =>
      supabase
        .from("match_predictions")
        .select("match_id, user_id")
        .in("match_id", matchIds)
        .neq("status", "DRAFT")
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ match_id: string; user_id: string; status: string }>((from, to) =>
      supabase
        .from("bets")
        .select("match_id, user_id, status")
        .in("match_id", matchIds)
        .in("status", COUNTED_BET_STATUSES)
        .order("id")
        .range(from, to)
    ),
  ]);

  for (const row of predictions) {
    const entry = result.get(row.match_id);
    if (entry && eligibleIds.has(row.user_id)) entry.predictors++;
  }
  const bettorsByMatch = new Map<string, Set<string>>();
  for (const row of bets) {
    const entry = result.get(row.match_id);
    if (!entry || !eligibleIds.has(row.user_id)) continue;
    entry.bets++;
    if (row.status === "SUBMITTED") entry.pendingBets++;
    const bettors = bettorsByMatch.get(row.match_id) ?? new Set<string>();
    bettorsByMatch.set(row.match_id, bettors.add(row.user_id));
  }
  for (const [matchId, bettors] of bettorsByMatch) result.get(matchId)!.bettors = bettors.size;
  return result;
}

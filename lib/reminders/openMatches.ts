import type { SupabaseClient } from "@supabase/supabase-js";
import { unpublishedDailySeriesIds } from "@/lib/queries/dailyVisibility";

// Matchs encore à pronostiquer d'ici `windowHours`, partagé par le rappel du
// soir (matchesReminder.ts) et le segment admin « sans prono ce soir ».

export type OpenMatch = {
  id: string;
  home_team_id: string;
  away_team_id: string;
  scheduled_at: string;
  series_id: string;
};

/** Seuls comptent les matchs encore à pronostiquer (SCHEDULED, équipes connues)
 *  d'une compétition ACTIVE : un match reporté/annulé non resynchronisé, ou
 *  d'une compétition archivée (tests), ne doit jamais déclencher d'envoi. Les
 *  matchs « Match du jour » non publiés sont écartés (lecture en service_role,
 *  donc sans le filtre des écrans joueur). */
export async function listOpenMatches(
  supabase: SupabaseClient,
  windowHours: number,
  nowMs: number = Date.now()
): Promise<OpenMatch[]> {
  const { data: activeCompetitions } = await supabase.from("competitions").select("id").eq("status", "ACTIVE");
  const competitionIds = (activeCompetitions ?? []).map((c) => c.id as string);
  if (competitionIds.length === 0) return [];

  const windowEnd = new Date(nowMs + windowHours * 60 * 60 * 1000).toISOString();
  const { data: matchesData } = await supabase
    .from("matches")
    .select("id, home_team_id, away_team_id, scheduled_at, series_id")
    .in("competition_id", competitionIds)
    .eq("status", "SCHEDULED")
    .not("home_team_id", "is", null)
    .not("away_team_id", "is", null)
    .gt("scheduled_at", new Date(nowMs).toISOString())
    .lte("scheduled_at", windowEnd);

  const candidates = (matchesData ?? []) as OpenMatch[];
  if (candidates.length === 0) return [];

  const seriesIds = [...new Set(candidates.map((m) => m.series_id))];
  const { data: seriesData } = await supabase.from("series").select("id, round, slot_index").in("id", seriesIds);
  const hiddenSeries = new Set(
    unpublishedDailySeriesIds(
      ((seriesData ?? []) as { id: string; round: string; slot_index: number }[])
        .filter((s) => s.round === "DAILY")
        .map((s) => ({ id: s.id, slot_index: s.slot_index })),
      nowMs
    )
  );
  return candidates.filter((m) => !hiddenSeries.has(m.series_id));
}

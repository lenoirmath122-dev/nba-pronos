import { readCompetitionAnnouncements } from "@/lib/announcements/read";
import { getServerClient } from "@/lib/supabase/server";
import { getActiveCompetition } from "@/lib/cache/commonData";
import { XMAS_COMBO_SLOT_INDEX } from "@/lib/scoring/xmasCombo";
import { resolveXmasCupPopup, type XmasCupPopupState } from "@/lib/xmasCupPopup/eligibility";

// État de la popup Christmas Cup (connecté ou visiteur). Lecture légère :
// compétition active, série DAILY du 25, coups d'envoi de ses matchs.
export async function getXmasCupPopupState(): Promise<XmasCupPopupState | null> {
  const supabase = await getServerClient();
  const competition = await getActiveCompetition(supabase);
  if (!competition || competition.type !== "DAILY_MATCH") return null;
  // Compétition avec ses propres annonces (ou lecture impossible) : popup générique seule.
  if ((await readCompetitionAnnouncements(competition.id)).status !== "none") return null;

  const [{ data: seriesData }, { data: userData }] = await Promise.all([
    supabase
      .from("series")
      .select("id")
      .eq("competition_id", competition.id)
      .eq("round", "DAILY")
      .eq("slot_index", XMAS_COMBO_SLOT_INDEX)
      .maybeSingle<{ id: string }>(),
    supabase.auth.getUser(),
  ]);
  if (!seriesData) return null;

  const { data: matches } = await supabase.from("matches").select("scheduled_at").eq("series_id", seriesData.id);
  return resolveXmasCupPopup({
    competitionType: competition.type,
    hasXmasSeries: true,
    xmasMatchTimes: ((matches ?? []) as { scheduled_at: string | null }[]).map((m) => m.scheduled_at),
    authenticated: Boolean(userData.user),
    nowMs: Date.now(),
  });
}

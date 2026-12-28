import { resolveAnnouncementPopup, type AnnouncementPopupState } from "@/lib/announcements/popup";
import { readCompetitionAnnouncements } from "@/lib/announcements/read";
import { getActiveCompetition, getCompetitionRows } from "@/lib/cache/commonData";
import { resolveCompetitionSettings } from "@/lib/competitions/settings";
import { effectiveNbaCupDeadline } from "@/lib/nbaCupPopup/eligibility";
import { getServerClient } from "@/lib/supabase/server";

// Popup d'annonce de la compétition active, pour la session courante.
export async function getAnnouncementPopupState(): Promise<AnnouncementPopupState | null> {
  const supabase = await getServerClient();
  const competition = await getActiveCompetition(supabase);
  if (!competition) return null;
  const read = await readCompetitionAnnouncements(competition.id);
  if (read.status !== "ok" || !read.content?.popup.enabled) return null;

  const rows = await getCompetitionRows(supabase);
  const row = rows.find((c) => c.id === competition.id);
  const bracketDeadline =
    competition.type === "NBA_CUP"
      ? effectiveNbaCupDeadline(competition.bracket_deadline, resolveCompetitionSettings(row).cupWindows)
      : competition.bracket_deadline;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  let filled: number | null = user ? 0 : null;
  let total = 0;
  if (competition.type !== "DAILY_MATCH") {
    const { count } = await supabase
      .from("series")
      .select("id", { count: "exact", head: true })
      .eq("competition_id", competition.id);
    total = count ?? 0;
    if (user) {
      const { data: bracket } = await supabase
        .from("brackets")
        .select("id")
        .eq("competition_id", competition.id)
        .eq("user_id", user.id)
        .maybeSingle<{ id: string }>();
      if (bracket) {
        const picks = await supabase
          .from("bracket_picks")
          .select("id", { count: "exact", head: true })
          .eq("bracket_id", bracket.id)
          .not("predicted_winner_team_id", "is", null);
        filled = picks.count ?? 0;
      }
    }
  }

  return resolveAnnouncementPopup({
    competition: { id: competition.id, type: competition.type, endsOn: row?.ends_on ?? null },
    popup: read.content.popup,
    bracketDeadline,
    filled,
    total,
    nowMs: Date.now(),
  });
}

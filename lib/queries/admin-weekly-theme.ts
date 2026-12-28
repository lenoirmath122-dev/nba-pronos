import "server-only";
import { getServerClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/recaps/period";
import { currentWeekEndDate } from "@/lib/weeklyTheme/week";

// Écran admin des semaines : la semaine en cours et les suivantes, avec leur
// habillage (brouillon ou publié) et la liste des équipes.

const WEEKS_AHEAD = 6;

export type AdminWeek = {
  weekEndDate: string;
  name: string;
  question: string;
  teams: string[];
  status: "NONE" | "DRAFT" | "PUBLISHED";
};

export type AdminWeeksData = {
  competitionName: string;
  weeks: AdminWeek[];
  teams: { abbreviation: string; name: string }[];
};

export async function getAdminWeeks(nowMs: number = Date.now()): Promise<AdminWeeksData | { error: string } | null> {
  const supabase = await getServerClient();
  const { data: competition } = await supabase
    .from("competitions")
    .select("id, name")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string; name: string }>();
  if (!competition) return null;

  const first = currentWeekEndDate(nowMs);
  const [themes, teams] = await Promise.all([
    supabase
      .from("weekly_themes")
      .select("week_end_date, name, question, team_abbreviations, status")
      .eq("competition_id", competition.id)
      .gte("week_end_date", first),
    supabase.from("teams").select("abbreviation, name").order("name"),
  ]);
  if (themes.error) return { error: "Indisponible : la migration weekly_themes n'est pas encore poussée." };

  type Row = { week_end_date: string; name: string; question: string; team_abbreviations: string[]; status: "DRAFT" | "PUBLISHED" };
  const byWeek = new Map((themes.data as Row[]).map((row) => [row.week_end_date, row]));
  return {
    competitionName: competition.name,
    teams: (teams.data ?? []) as { abbreviation: string; name: string }[],
    weeks: Array.from({ length: WEEKS_AHEAD }, (_, index) => {
      const weekEndDate = addDays(first, index * 7);
      const row = byWeek.get(weekEndDate);
      return {
        weekEndDate,
        name: row?.name ?? "",
        question: row?.question ?? "",
        teams: row?.team_abbreviations ?? [],
        status: row?.status ?? "NONE",
      };
    }),
  };
}

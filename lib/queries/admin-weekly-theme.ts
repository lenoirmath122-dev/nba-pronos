import "server-only";
import { getServerClient } from "@/lib/supabase/server";
import { readPayload } from "@/lib/drafts/schema";
import { addDays } from "@/lib/recaps/period";
import { fillWeek, type ThemeRow } from "@/lib/weeklyTheme/fillWeek";
import { currentWeekEndDate } from "@/lib/weeklyTheme/week";

// Écran admin des semaines : la semaine en cours et les suivantes, avec leur
// habillage (brouillon ou publié) et la liste des équipes. Une semaine saisie
// avant le lancement mais incomplète (donc non créée) est reprise du brouillon.

const WEEKS_AHEAD = 6;

export type AdminWeek = {
  weekEndDate: string;
  name: string;
  question: string;
  teams: string[];
  /** TO_COMPLETE : saisie dans le brouillon de lancement, pas encore créée. */
  status: "NONE" | "TO_COMPLETE" | "DRAFT" | "PUBLISHED";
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
  const [themes, teams, draft] = await Promise.all([
    supabase
      .from("weekly_themes")
      .select("week_end_date, name, question, team_abbreviations, status")
      .eq("competition_id", competition.id)
      .gte("week_end_date", first),
    supabase.from("teams").select("abbreviation, name").order("name"),
    supabase
      .from("competition_drafts")
      .select("payload")
      .eq("launched_competition_id", competition.id)
      .limit(1)
      .maybeSingle<{ payload: unknown }>(),
  ]);
  if (themes.error) return { error: "Indisponible : la migration weekly_themes n'est pas encore poussée." };

  const drafted = new Map(readPayload(draft.data?.payload, first).weeks.map((week) => [week.weekEndDate, week]));
  const byWeek = new Map((themes.data as ThemeRow[]).map((row) => [row.week_end_date, row]));
  return {
    competitionName: competition.name,
    teams: (teams.data ?? []) as { abbreviation: string; name: string }[],
    weeks: Array.from({ length: WEEKS_AHEAD }, (_, index) => {
      const weekEndDate = addDays(first, index * 7);
      return fillWeek(weekEndDate, byWeek.get(weekEndDate), drafted.get(weekEndDate));
    }),
  };
}

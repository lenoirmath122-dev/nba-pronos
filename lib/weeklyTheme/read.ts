import { cache } from "react";
import type { getServerClient } from "@/lib/supabase/server";
import { teamNickname } from "@/lib/labels/pronos";
import { themeColors } from "./colors";
import { currentWeekEndDate } from "./week";

type SupabaseServerClient = Awaited<ReturnType<typeof getServerClient>>;

export type WeekTheme = {
  weekEndDate: string;
  /** Sans nom saisi : les équipes (« Spurs · Lakers »). */
  name: string;
  question: string;
  teams: { abbreviation: string; nickname: string }[];
};

function teamsLabel(teams: WeekTheme["teams"]): string {
  return teams.map((team) => team.nickname).join(" · ");
}

/** Semaine PUBLIÉE en cours de la compétition, ou null. Lecture tolérante comme
 *  readWeeklyRankingFlag : table absente (migration pas appliquée) ou toute
 *  autre erreur = pas de semaine, l'écran reste celui d'avant. Le filtre
 *  `PUBLISHED` est explicite : la RLS laisse un admin lire les brouillons. */
export async function readCurrentWeekTheme(
  supabase: SupabaseServerClient,
  competitionId: string,
  nowMs: number = Date.now(),
): Promise<WeekTheme | null> {
  return readWeekTheme(supabase, competitionId, currentWeekEndDate(nowMs));
}

/** Semaine publiée repérée par le lundi qui la clôt. */
export async function readWeekTheme(
  supabase: SupabaseServerClient,
  competitionId: string,
  weekEndDate: string,
): Promise<WeekTheme | null> {
  try {
    const { data, error } = await supabase
      .from("weekly_themes")
      .select("name, question, team_abbreviations")
      .eq("competition_id", competitionId)
      .eq("week_end_date", weekEndDate)
      .eq("status", "PUBLISHED")
      .maybeSingle<{ name: string; question: string; team_abbreviations: string[] }>();
    if (error || !data) return null;
    const abbreviations = data.team_abbreviations.filter((a) => themeColors(a) !== null);
    if (abbreviations.length === 0) return null;
    const { data: rows } = await supabase.from("teams").select("abbreviation, name").in("abbreviation", abbreviations);
    const names = new Map((rows ?? []).map((t: { abbreviation: string; name: string }) => [t.abbreviation, t.name]));
    const teams = abbreviations.map((abbreviation) => {
      const name = names.get(abbreviation);
      return { abbreviation, nickname: name ? teamNickname(name) : abbreviation };
    });
    return { weekEndDate, name: data.name || teamsLabel(teams), question: data.question, teams };
  } catch {
    return null;
  }
}

/** Version dédoublonnée sur la durée d'un rendu serveur. */
export const getCurrentWeekTheme = cache(async (competitionId: string): Promise<WeekTheme | null> => {
  const { getServerClient } = await import("@/lib/supabase/server");
  return readCurrentWeekTheme(await getServerClient(), competitionId);
});

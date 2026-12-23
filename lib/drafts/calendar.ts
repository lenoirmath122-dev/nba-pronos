import "server-only";

import { getMatchesByDate, normalizeMatchStatus } from "@/lib/nba/client";
import { getServiceClient } from "@/lib/supabase/service";
import { isTestEnv } from "@/lib/testEnv/config";
import { simulatedCalendar } from "@/lib/testEnv/simulateCalendar";
import type { FetchDay } from "./rules";
import type { CalendarGame } from "./schema";

// Calendrier NBA d'un jour (heure de New York) avec nos identifiants d'équipes.
// Une requête Highlightly par jour.

export async function calendarFetcher(): Promise<FetchDay> {
  if (isTestEnv()) {
    const { data: teams, error: teamsError } = await getServiceClient().from("teams").select("id").order("conference").order("abbreviation");
    if (teamsError) throw new Error(`Équipes illisibles : ${teamsError.message}`);
    return simulatedCalendar((teams ?? []).map((t) => t.id as string));
  }
  const { data, error } = await getServiceClient()
    .from("entity_mappings")
    .select("internal_id, source_ref")
    .eq("entity_type", "TEAM")
    .eq("source_type", "HIGHLIGHTLY");
  if (error) throw new Error(`Correspondances d'équipes illisibles : ${error.message}`);
  const teamByRef = new Map((data ?? []).map((m) => [m.source_ref as string, m.internal_id as string]));

  return async (day) => {
    const { data: matches, requestsRemaining } = await getMatchesByDate(day);
    const games: CalendarGame[] = [];
    for (const match of matches) {
      const home = teamByRef.get(String(match.homeTeam.id));
      const away = teamByRef.get(String(match.awayTeam.id));
      const { status } = normalizeMatchStatus(match.state.description);
      if (!home || !away || status === "CANCELLED" || status === "POSTPONED") continue;
      games.push({ ref: String(match.id), date: new Date(match.date).toISOString(), home, away });
    }
    return { games: games.sort((a, b) => a.date.localeCompare(b.date)), requestsRemaining };
  };
}

import "server-only";

import { unstable_cache } from "next/cache";
import { getMatchesByDate, normalizeMatchStatus } from "@/lib/nba/client";
import { getServiceClient } from "@/lib/supabase/service";
import type { FetchDay } from "./rules";
import type { CalendarGame } from "./schema";

// Calendrier NBA d'un jour (heure de New York) avec nos identifiants d'équipes.
// Une requête Highlightly par jour.

/** Durée de réutilisation d'un jour déjà lu, tous brouillons confondus. */
const REUSE_SECONDS = 6 * 3600;

type DayMatch = { id: number; date: string; status: string; home: string; away: string };

async function readDay(day: string): Promise<{ matches: DayMatch[]; requestsRemaining: number | null }> {
  const { data, requestsRemaining } = await getMatchesByDate(day);
  const matches = data.map((m) => ({
    id: m.id,
    date: m.date,
    status: m.state.description,
    home: String(m.homeTeam.id),
    away: String(m.awayTeam.id),
  }));
  return { matches, requestsRemaining };
}

/** Quota de 100 requêtes par jour : un jour lu récemment n'est pas redemandé
 *  (`requestsRemaining` vaut alors null, rien n'a été consommé). */
async function readDayReused(day: string): ReturnType<typeof readDay> {
  let requestsRemaining: number | null = null;
  const matches = await unstable_cache(
    async () => {
      const fresh = await readDay(day);
      requestsRemaining = fresh.requestsRemaining;
      return fresh.matches;
    },
    ["draft-calendar-day", day],
    { revalidate: REUSE_SECONDS },
  )();
  return { matches, requestsRemaining };
}

/** `reuse` : accepte un jour lu il y a moins de 6 h (chargement d'un brouillon).
 *  Sans lui, relecture réelle (contrôle des horaires, ajout en cours de route). */
export async function calendarFetcher({ reuse = false }: { reuse?: boolean } = {}): Promise<FetchDay> {
  const { data, error } = await getServiceClient()
    .from("entity_mappings")
    .select("internal_id, source_ref")
    .eq("entity_type", "TEAM")
    .eq("source_type", "HIGHLIGHTLY");
  if (error) throw new Error(`Correspondances d'équipes illisibles : ${error.message}`);
  const teamByRef = new Map((data ?? []).map((m) => [m.source_ref as string, m.internal_id as string]));

  return async (day) => {
    const { matches, requestsRemaining } = await (reuse ? readDayReused(day) : readDay(day));
    const games: CalendarGame[] = [];
    for (const match of matches) {
      const home = teamByRef.get(match.home);
      const away = teamByRef.get(match.away);
      const { status } = normalizeMatchStatus(match.status);
      if (!home || !away || status === "CANCELLED" || status === "POSTPONED") continue;
      games.push({ ref: String(match.id), date: new Date(match.date).toISOString(), home, away });
    }
    return { games: games.sort((a, b) => a.date.localeCompare(b.date)), requestsRemaining };
  };
}

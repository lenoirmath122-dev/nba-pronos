import "server-only";

import { fetchAndStoreDay, readStoredDay, toStoredMatches } from "@/lib/nba/calendarStore";
import { normalizeMatchStatus } from "@/lib/nba/client";
import { getServiceClient } from "@/lib/supabase/service";
import type { FetchDay } from "./rules";
import type { CalendarGame } from "./schema";

// Calendrier NBA d'un jour (heure de New York) avec nos identifiants d'équipes.
// Au plus une requête Highlightly par jour, aucune si le jour est enregistré.

/** `reuse` : prend d'abord les jours enregistrés (chargement d'un brouillon) ;
 *  `requestsRemaining` vaut alors null, rien n'a été consommé. Sans lui, lecture
 *  réelle (contrôle des horaires, ajout d'un match en cours de route). */
export async function calendarFetcher({ reuse = false }: { reuse?: boolean } = {}): Promise<FetchDay> {
  const { data, error } = await getServiceClient()
    .from("entity_mappings")
    .select("internal_id, source_ref")
    .eq("entity_type", "TEAM")
    .eq("source_type", "HIGHLIGHTLY");
  if (error) throw new Error(`Correspondances d'équipes illisibles : ${error.message}`);
  const teamByRef = new Map((data ?? []).map((m) => [m.source_ref as string, m.internal_id as string]));

  return async (day) => {
    const stored = reuse ? await readStoredDay(day) : null;
    const fresh = stored ? null : await fetchAndStoreDay(day);
    const matches = stored ?? toStoredMatches(fresh?.data ?? []);
    const requestsRemaining = fresh?.requestsRemaining ?? null;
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

import "server-only";

import { z } from "zod";
import { getMatchesByDate, type FetchResult, type RawMatch } from "./client";
import { getServiceClient } from "@/lib/supabase/service";

// Calendrier NBA déjà lu (table nba_calendar_days) : évite de redemander à l'API,
// limitée à 100 lectures par jour, un jour qu'on connaît. La table n'est qu'une
// réserve : si elle est absente ou en erreur, on lit l'API comme avant.

const DAY_MS = 24 * 3600 * 1000;
/** Au-delà, un jour enregistré est relu (la NBA déplace parfois des matchs). */
const MAX_AGE_MS = 7 * DAY_MS;
/** Un jour sans match est relu plus tôt : il peut être publié plus tard. */
const MAX_AGE_EMPTY_MS = DAY_MS;

const storedMatchSchema = z.object({
  id: z.number(),
  date: z.string(),
  status: z.string(),
  home: z.string(),
  away: z.string(),
});
/** `home` et `away` : identifiants d'équipes Highlightly. */
export type StoredMatch = z.infer<typeof storedMatchSchema>;

export function toStoredMatches(matches: RawMatch[]): StoredMatch[] {
  return matches.map((m) => ({
    id: m.id,
    date: m.date,
    status: m.state.description,
    home: String(m.homeTeam.id),
    away: String(m.awayTeam.id),
  }));
}

/** Lit un jour sur l'API et l'enregistre. Un échec d'enregistrement ne bloque rien. */
export async function fetchAndStoreDay(day: string): Promise<FetchResult<RawMatch[]>> {
  const result = await getMatchesByDate(day);
  try {
    const { error } = await getServiceClient()
      .from("nba_calendar_days")
      .upsert({ day, matches: toStoredMatches(result.data), fetched_at: new Date().toISOString() }, { onConflict: "day" });
    if (error) console.warn(`[calendrier] ${day} non enregistré : ${error.message}`);
  } catch (error) {
    console.warn(`[calendrier] ${day} non enregistré : ${String(error)}`);
  }
  return result;
}

/** Jour enregistré et encore assez récent, sinon null (à lire sur l'API). */
export async function readStoredDay(day: string, nowMs: number = Date.now()): Promise<StoredMatch[] | null> {
  try {
    const { data, error } = await getServiceClient()
      .from("nba_calendar_days")
      .select("matches, fetched_at")
      .eq("day", day)
      .maybeSingle<{ matches: unknown; fetched_at: string }>();
    if (error || !data) return null;
    const parsed = z.array(storedMatchSchema).safeParse(data.matches);
    if (!parsed.success) return null;
    const maxAge = parsed.data.length === 0 ? MAX_AGE_EMPTY_MS : MAX_AGE_MS;
    return nowMs - Date.parse(data.fetched_at) < maxAge ? parsed.data : null;
  } catch {
    return null;
  }
}

import type { getServerClient } from "@/lib/supabase/server";
import { isDailyDayPublished, slotToNyDay } from "@/lib/dates/paris";
import { getCompetitionRows, getDailySeriesRows, type DailySeriesRow } from "@/lib/cache/commonData";
import { publicationRules, type PublicationRule } from "@/lib/competitions/settings";

// Masquage côté joueur des matchs du « Match du jour » dont le jour NY n'est
// pas encore publié (fenêtre glissante : 10h Paris le D-6, voir
// lib/dates/paris.ts::dailyPublishAt). La RLS laisse
// tout visible (décision du 07/10/2026 : filtre JS, pas de migration RLS) :
// ce filtre ne protège donc que les écrans qui l'appliquent — la seule
// conséquence d'une fuite (temps réel, REST) est de lire un match avant 10h.
// Ne touche jamais les séries Playoffs/Cup : seule `round = 'DAILY'` est lue.

type SupabaseServerClient = Awaited<ReturnType<typeof getServerClient>>;

// UUID nul : valeur de remplissage pour que `not in (...)` ne soit jamais vide.
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** Séries DAILY non publiées à `nowMs` (pur, testé). Compétition sans règle
 *  connue (créée depuis la dernière mise en cache) : masquée par prudence. */
export function unpublishedDailySeriesIds(
  rows: DailySeriesRow[],
  nowMs: number,
  rules: ReadonlyMap<string, PublicationRule>
): string[] {
  return rows
    .filter((r) => {
      const rule = rules.get(r.competition_id);
      return !rule || !isDailyDayPublished(slotToNyDay(r.slot_index), nowMs, rule);
    })
    .map((r) => r.id);
}

/** Valeur `(id1,id2,...)` pour `.not("series_id", "in", <valeur>)` : exclut les
 *  matchs des jours non publiés. Une requête légère (≤ ~40 séries DAILY). */
export async function hiddenSeriesFilter(supabase: SupabaseServerClient, nowMs: number = Date.now()): Promise<string> {
  return `(${[NIL_UUID, ...(await hiddenSeriesIds(supabase, nowMs))].join(",")})`;
}

/** Ids des séries DAILY non publiées. Les séries sont lues via le cache commun
 *  (tag « series ») ; le calcul « publié ou non » reste fait ici avec l'heure
 *  courante, jamais mis en cache. */
export async function hiddenSeriesIds(supabase: SupabaseServerClient, nowMs: number = Date.now()): Promise<string[]> {
  const rows = await getDailySeriesRows(supabase);
  if (rows.length === 0) return [];
  return unpublishedDailySeriesIds(rows, nowMs, publicationRules(await getCompetitionRows(supabase)));
}

/** Vrai si ce match appartient à un jour DAILY non publié (garde des actions). */
export async function isMatchHiddenByPublication(
  supabase: SupabaseServerClient,
  seriesId: string,
  nowMs: number = Date.now()
): Promise<boolean> {
  const { data, error } = await supabase
    .from("series")
    .select("id, round, slot_index, competition_id")
    .eq("id", seriesId)
    .maybeSingle();
  // Lecture en échec : on ne laisse pas pronostiquer un match peut-être caché.
  if (error) return true;
  if (!data || data.round !== "DAILY") return false;
  const rules = publicationRules(await getCompetitionRows(supabase));
  return unpublishedDailySeriesIds([data as DailySeriesRow], nowMs, rules).length > 0;
}

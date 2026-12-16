import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToAdmins } from "@/lib/push/admins";
import {
  buildResolutionPush,
  buildValidationPush,
  countBetsToResolve,
  decideAlert,
  type ResolvableBet,
} from "@/lib/admin-alerts/rules";

// Alertes push aux admins quand un pari attend une décision. service_role
// (appelées hors session admin : soumission d'un joueur, synchro, cron).
// Aucune de ces fonctions ne lève : une alerte ratée ne doit faire échouer ni
// une soumission ni une synchro.

const RESOLUTION_STATE_KEY = "resolution_notified_total";

type ServiceClient = ReturnType<typeof getServiceClient>;

async function activeCompetitionId(supabase: ServiceClient): Promise<string | null> {
  const { data, error } = await supabase.from("competitions").select("id").eq("status", "ACTIVE").maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.id as string | undefined) ?? null;
}

/** Après une soumission : prévient seulement si le pari est resté SUBMITTED
 *  (l'IA n'a pas su le calculer). */
export async function notifyPendingValidation(betId: string): Promise<void> {
  try {
    const supabase = getServiceClient();
    const competitionId = await activeCompetitionId(supabase);
    if (!competitionId) return;

    const { data: bet, error: betError } = await supabase
      .from("bets")
      .select("status, competition_id")
      .eq("id", betId)
      .maybeSingle();
    if (betError) throw new Error(betError.message);
    if (bet?.status !== "SUBMITTED" || bet.competition_id !== competitionId) return;

    const { count, error } = await supabase
      .from("bets")
      .select("id", { count: "exact", head: true })
      .eq("competition_id", competitionId)
      .eq("status", "SUBMITTED");
    if (error) throw new Error(error.message);
    await sendPushToAdmins(buildValidationPush(count ?? 1, betId));
  } catch (error) {
    console.error("notifyPendingValidation : échec non bloquant", error instanceof Error ? error.message : error);
  }
}

async function countPendingResolution(supabase: ServiceClient): Promise<number> {
  const competitionId = await activeCompetitionId(supabase);
  if (!competitionId) return 0;

  const { data, error } = await supabase
    .from("bets")
    .select("scope, series_id, match_id, is_calculable")
    .eq("competition_id", competitionId)
    .eq("status", "VALIDATED")
    .or("is_calculable.is.null,is_calculable.eq.false");
  if (error) throw new Error(error.message);
  const bets = (data ?? []) as ResolvableBet[];
  if (bets.length === 0) return 0;

  const matchIds = [...new Set(bets.filter((b) => b.scope === "MATCH" && b.match_id).map((b) => b.match_id as string))];
  const seriesIds = [...new Set(bets.filter((b) => b.scope === "SERIES").map((b) => b.series_id))];
  const [matches, series] = await Promise.all([
    matchIds.length
      ? supabase.from("matches").select("id").in("id", matchIds).eq("status", "FINISHED")
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
    seriesIds.length
      ? supabase.from("series").select("id").in("id", seriesIds).eq("official_status", "FINISHED")
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
  ]);
  const readError = matches.error ?? series.error;
  if (readError) throw new Error(readError.message);

  return countBetsToResolve(
    bets,
    new Set((matches.data ?? []).map((m) => m.id as string)),
    new Set((series.data ?? []).map((s) => s.id as string)),
  );
}

/** À l'arrivée de résultats (synchro, garde) et après une résolution admin :
 *  prévient si le total à résoudre a augmenté, mémorise s'il a changé. Un push
 *  non parti (aucun appareil, panne) n'est pas mémorisé : retenté au passage
 *  suivant. */
export async function notifyPendingResolution(): Promise<void> {
  try {
    const supabase = getServiceClient();
    const total = await countPendingResolution(supabase);

    const { data: state, error: stateError } = await supabase
      .from("admin_alert_state")
      .select("value")
      .eq("key", RESOLUTION_STATE_KEY)
      .maybeSingle();
    if (stateError) throw new Error(stateError.message);

    const { notify, store } = decideAlert((state?.value as number | undefined) ?? 0, total);
    if (notify && !(await sendPushToAdmins(buildResolutionPush(total))).ok) return;
    if (!store) return;

    const { error } = await supabase
      .from("admin_alert_state")
      .upsert({ key: RESOLUTION_STATE_KEY, value: total, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error("notifyPendingResolution : échec non bloquant", error instanceof Error ? error.message : error);
  }
}

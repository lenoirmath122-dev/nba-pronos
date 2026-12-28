import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToSubscriptions, ttlUntil, type PushSubscriptionRow } from "@/lib/push/send";
import { betDecisionMessage, type BetDecision } from "@/lib/push/betDecisionMessage";
import { computeBetDeadlines } from "@/lib/scoring/bet-deadline";
import { betDifficultyPoints, type CompetitionTypeValue } from "@/lib/scoring/engine";

// Prévient un joueur que l'équipe a traité son prono perso (valeur, ou motif du
// refus). Même contrat que notifyPseudoDecision : ne lève jamais, une notif
// ratée n'annule pas la décision. Le joueur sans push voit la valeur sur sa carte.

type BetRow = {
  user_id: string;
  competition_id: string;
  description: string | null;
  scope: "MATCH" | "SERIES";
  match_id: string | null;
  series_id: string;
  status: string;
  validated_difficulty: number | null;
  refusal_reason: string | null;
};

/** `onlyBeforeKickoff` : relance de l'IA ou niveau corrigé, inutile une fois le
 *  match commencé. */
export async function notifyBetDecision(
  betId: string,
  decision: BetDecision,
  options: { onlyBeforeKickoff?: boolean } = {}
): Promise<void> {
  try {
    const supabase = getServiceClient();
    const { data, error } = await supabase
      .from("bets")
      .select(
        "user_id, competition_id, description, scope, match_id, series_id, status, validated_difficulty, refusal_reason"
      )
      .eq("id", betId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const bet = data as BetRow | null;
    // Le pari a pu bouger entre la décision et l'envoi (modifié, annulé).
    if (!bet?.description || bet.status !== (decision === "REJECTED" ? "REJECTED" : "VALIDATED")) return;

    const deadline =
      (
        await computeBetDeadlines(supabase as unknown as Parameters<typeof computeBetDeadlines>[0], [
          { id: betId, scope: bet.scope, seriesId: bet.series_id, matchId: bet.match_id },
        ])
      ).get(betId) ?? null;
    const isOpen = deadline === null || Date.parse(deadline) > Date.now();
    if (options.onlyBeforeKickoff && !isOpen) return;

    const { data: player } = await supabase
      .from("users")
      .select("id")
      .eq("id", bet.user_id)
      .eq("status", "ACTIVE")
      .eq("notification_preference", "PUSH")
      .maybeSingle();
    if (!player) return;

    const { data: subsData } = await supabase
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh_key, auth_key")
      .eq("user_id", bet.user_id);
    const subscriptions = (subsData ?? []) as PushSubscriptionRow[];
    if (subscriptions.length === 0) return;

    const targetId = bet.scope === "MATCH" ? bet.match_id : bet.series_id;
    const [{ data: competition }, { data: reopened }] = await Promise.all([
      supabase.from("competitions").select("type").eq("id", bet.competition_id).maybeSingle(),
      supabase.from("bet_reopenings").select("id").eq("user_id", bet.user_id).eq("target_id", targetId).maybeSingle(),
    ]);
    const type = competition?.type as CompetitionTypeValue | undefined;
    const message = betDecisionMessage({
      decision,
      description: bet.description,
      points:
        type && bet.validated_difficulty !== null ? (betDifficultyPoints(type)[bet.validated_difficulty] ?? null) : null,
      refusalReason: bet.refusal_reason,
      canReopen: isOpen && !reopened,
    });

    const url =
      bet.scope === "SERIES"
        ? `/bracket#series-${bet.series_id}`
        : `${isOpen ? "/play" : "/play/results"}#match-${bet.match_id}`;
    const { deadSubscriptionIds } = await sendPushToSubscriptions(
      subscriptions,
      { ...message, url, tag: `bet-${betId}` },
      isOpen && deadline !== null ? { ttlSeconds: ttlUntil(deadline) } : {}
    );
    if (deadSubscriptionIds.length > 0) {
      await supabase.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
    }
  } catch (error) {
    console.error("notifyBetDecision : échec non bloquant", error instanceof Error ? error.message : error);
  }
}

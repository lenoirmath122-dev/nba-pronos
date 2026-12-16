import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import { getPlayers, type PlayerRow } from "@/lib/queries/admin-players";
import { getServiceClient } from "@/lib/supabase/service";

// Fiche joueur (CHANTIER_REFONTE_ADMIN, lot 4) : derniers pronos et paris,
// ligues, rappels reçus. Les journaux d'envoi (reminder_log,
// admin_broadcast_deliveries) ne sont lisibles qu'en service_role.

const HISTORY = 10;

const REMINDER_LABELS: Record<string, string> = {
  MATCH_TONIGHT: "Match ce soir",
  MATCH_8H: "Matchs à venir",
  MATCH_AVAILABLE: "Nouveaux matchs",
  BRACKET_DEADLINE: "Échéance bracket",
};

const BET_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  SUBMITTED: "À valider",
  VALIDATED: "Validé",
  REJECTED: "Refusé",
  CANCELLED: "Annulé",
  WON: "Gagné",
  LOST: "Perdu",
};

export type PlayerSheet = {
  player: PlayerRow;
  pronos: { id: string; match: string; pick: string; at: string | null }[];
  bets: { id: string; description: string; status: string; match: string | null; at: string }[];
  leagues: { id: string; name: string }[];
  reminders: { key: string; label: string; detail: string | null; at: string }[];
};

type MatchRow = { id: string; home_team_id: string | null; away_team_id: string | null };

export async function getPlayerSheet(userId: string): Promise<PlayerSheet | null> {
  const session = await requireAdmin();
  if (isFailure(session)) return null;
  const { supabase } = session;

  const player = (await getPlayers()).find((p) => p.userId === userId);
  if (!player) return null;

  const service = getServiceClient();
  const [predictions, bets, memberships, reminders, deliveries, teams] = await Promise.all([
    supabase
      .from("match_predictions")
      .select("id, match_id, predicted_winner_team_id, predicted_margin, validated_at")
      .eq("user_id", userId)
      .neq("status", "DRAFT")
      .order("validated_at", { ascending: false, nullsFirst: false })
      .limit(HISTORY),
    supabase
      .from("bets")
      .select("id, description, status, match_id, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(HISTORY),
    supabase.from("league_memberships").select("league_id").eq("user_id", userId),
    service
      .from("reminder_log")
      .select("id, kind, ref_id, sent_at")
      .eq("user_id", userId)
      .order("sent_at", { ascending: false })
      .limit(HISTORY),
    service
      .from("admin_broadcast_deliveries")
      .select("broadcast_id, channel, status, sent_at")
      .eq("user_id", userId)
      .in("status", ["sent", "acked"])
      .order("sent_at", { ascending: false })
      .limit(HISTORY),
    supabase.from("teams").select("id, abbreviation"),
  ]);

  const leagueIds = (memberships.data ?? []).map((m) => m.league_id as string);
  const matchIds = [
    ...(predictions.data ?? []).map((p) => p.match_id as string),
    ...(bets.data ?? []).map((b) => b.match_id as string | null),
    ...(reminders.data ?? []).map((r) => r.ref_id as string),
  ].filter((id): id is string => Boolean(id));
  const broadcastIds = (deliveries.data ?? []).map((d) => d.broadcast_id as string);

  const [leagues, matches, broadcasts] = await Promise.all([
    supabase.from("leagues").select("id, name").in("id", leagueIds).order("name"),
    supabase.from("matches").select("id, home_team_id, away_team_id").in("id", matchIds),
    service.from("admin_broadcasts").select("id, title").in("id", broadcastIds),
  ]);

  const abbrev = new Map((teams.data ?? []).map((t) => [t.id as string, t.abbreviation as string]));
  const matchLabel = new Map(
    ((matches.data ?? []) as MatchRow[]).map((m) => [
      m.id,
      `${abbrev.get(m.away_team_id ?? "") ?? "?"} @ ${abbrev.get(m.home_team_id ?? "") ?? "?"}`,
    ])
  );
  const titles = new Map((broadcasts.data ?? []).map((b) => [b.id as string, b.title as string]));

  const sent = [
    ...(reminders.data ?? []).map((r) => ({
      key: r.id as string,
      label: REMINDER_LABELS[r.kind as string] ?? (r.kind as string),
      detail: matchLabel.get(r.ref_id as string) ?? null,
      at: r.sent_at as string,
    })),
    ...(deliveries.data ?? []).map((d) => ({
      key: `${d.broadcast_id}-${d.channel}`,
      label: `Envoi admin (${d.channel})`,
      detail: titles.get(d.broadcast_id as string) ?? null,
      at: d.sent_at as string,
    })),
  ]
    .filter((r) => r.at)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, HISTORY);

  return {
    player,
    pronos: (predictions.data ?? []).map((p) => ({
      id: p.id as string,
      match: matchLabel.get(p.match_id as string) ?? "Match",
      pick: `${abbrev.get((p.predicted_winner_team_id as string) ?? "") ?? "?"}${p.predicted_margin ? ` de ${p.predicted_margin}` : ""}`,
      at: p.validated_at as string | null,
    })),
    bets: (bets.data ?? []).map((b) => ({
      id: b.id as string,
      description: b.description as string,
      status: BET_STATUS_LABELS[b.status as string] ?? (b.status as string),
      match: b.match_id ? (matchLabel.get(b.match_id as string) ?? null) : null,
      at: b.created_at as string,
    })),
    leagues: (leagues.data ?? []) as { id: string; name: string }[],
    reminders: sent,
  };
}

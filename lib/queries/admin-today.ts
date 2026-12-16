import { ELIGIBLE_PLAYER } from "@/lib/admin/eligiblePlayers";
import { fetchAll } from "@/lib/admin/fetchAll";
import { getEligiblePlayerIds, getMatchParticipation, type MatchParticipation } from "@/lib/queries/admin-participation";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Lecture des cartes « Aujourd'hui » de l'accueil admin (CHANTIER_REFONTE_ADMIN,
// lot 2) : plus ancienne tâche, prochain match, derniers inscrits.

const DAY_MS = 24 * 60 * 60 * 1000;
const LAST_SIGNUPS = 5;

export type TodayMatch = {
  matchId: string;
  scheduledAt: string;
  label: string;
  eligible: number;
  participation: MatchParticipation;
};

export type TodaySignups = {
  last24h: number;
  last7d: number;
  latest: { userId: string; pseudo: string; createdAt: string; hasPush: boolean }[];
};

/** Date de la plus ancienne tâche en attente (hors résolution, calculée avec
 *  les échéances par le tableau de bord). */
export async function getOldestPendingAt(competitionId: string | null): Promise<string | null> {
  const supabase = await getServerClient();
  const oldest = (table: string, column: string, status: string) =>
    supabase.from(table).select(column).eq("status", status).order(column, { ascending: true }).limit(1);

  const results = await Promise.all([
    competitionId
      ? supabase
          .from("bets")
          .select("submitted_at")
          .eq("competition_id", competitionId)
          .eq("status", "SUBMITTED")
          .order("submitted_at", { ascending: true })
          .limit(1)
      : Promise.resolve({ data: [] }),
    oldest("correction_requests", "created_at", "PENDING"),
    oldest("pseudo_change_requests", "created_at", "PENDING"),
    oldest("bug_reports", "created_at", "OPEN"),
    oldest("chat_message_reports", "created_at", "OPEN"),
  ]);

  const dates = results.flatMap(({ data }) =>
    ((data ?? []) as unknown as Record<string, string | null>[]).map((row) => Object.values(row)[0])
  );
  return dates.filter((date): date is string => Boolean(date)).sort()[0] ?? null;
}

export async function getNextMatch(competitionId: string | null): Promise<TodayMatch | null> {
  if (!competitionId) return null;
  const supabase = await getServerClient();

  const { data: match } = await supabase
    .from("matches")
    .select("id, scheduled_at, home_team_id, away_team_id")
    .eq("competition_id", competitionId)
    .gt("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(1)
    .maybeSingle<{ id: string; scheduled_at: string; home_team_id: string | null; away_team_id: string | null }>();
  if (!match) return null;

  const teamIds = [match.home_team_id, match.away_team_id].filter((id): id is string => id !== null);
  const [{ data: teams }, eligibleIds] = await Promise.all([
    supabase.from("teams").select("id, abbreviation").in("id", teamIds),
    getEligiblePlayerIds(supabase),
  ]);
  const abbrev = new Map((teams ?? []).map((t) => [t.id as string, t.abbreviation as string]));
  const participation = await getMatchParticipation(supabase, [match.id], eligibleIds);

  return {
    matchId: match.id,
    scheduledAt: match.scheduled_at,
    label: `${abbrev.get(match.away_team_id ?? "") ?? "?"} @ ${abbrev.get(match.home_team_id ?? "") ?? "?"}`,
    eligible: eligibleIds.size,
    participation: participation.get(match.id)!,
  };
}

export async function getRecentSignups(): Promise<TodaySignups> {
  const supabase = await getServerClient();
  const nowMs = Date.now();
  const rows = await fetchAll<{ id: string; pseudo: string; created_at: string }>((from, to) =>
    supabase
      .from("users")
      .select("id, pseudo, created_at")
      .match(ELIGIBLE_PLAYER)
      .gte("created_at", new Date(nowMs - 7 * DAY_MS).toISOString())
      .order("created_at", { ascending: false })
      .range(from, to)
  );

  const latest = rows.slice(0, LAST_SIGNUPS);
  let withPush = new Set<string>();
  if (latest.length > 0) {
    // Abonnements push : RLS réservée à leur propriétaire -> service_role,
    // derrière la garde admin du layout.
    const { data } = await getServiceClient()
      .from("push_subscriptions")
      .select("user_id")
      .in("user_id", latest.map((u) => u.id));
    withPush = new Set((data ?? []).map((s) => s.user_id as string));
  }

  return {
    last24h: rows.filter((u) => nowMs - Date.parse(u.created_at) <= DAY_MS).length,
    last7d: rows.length,
    latest: latest.map((u) => ({ userId: u.id, pseudo: u.pseudo, createdAt: u.created_at, hasPush: withPush.has(u.id) })),
  };
}

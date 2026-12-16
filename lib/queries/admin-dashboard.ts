import { ELIGIBLE_PLAYER } from "@/lib/admin/eligiblePlayers";
import { getServerClient } from "@/lib/supabase/server";
import { computeBetDeadlines } from "@/lib/scoring/bet-deadline";
import { isUnidentifiedPlayerBet } from "@/lib/queries/admin-resolution";
import { getWeeklyPopupPendingCounts } from "@/lib/queries/admin-weekly-popup";

// Lecture du tableau de bord admin (composants serveur uniquement),
// SPEC_ECRAN_ADMIN_DASHBOARD_V0_1 §6. Un seul module, appelé avec
// getServerClient() : les requêtes passent par la RLS en session admin
// (is_admin(), T3), jamais service_role — écran de lecture pure.

type SupabaseServerClient = Awaited<ReturnType<typeof getServerClient>>;

export type AdminDashboardData = {
  competitionId: string | null; // null = aucune compétition active (§8)
  competitionName: string | null;
  pendingValidationCount: number;
  pendingResolutionCount: number;
  /** p3-14 : parmi les paris à résoudre, ceux dont le joueur n'a jamais été identifié. */
  unidentifiedPlayerCount: number;
  /** Échéance la plus ancienne parmi les paris à résoudre. */
  oldestResolutionAt: string | null;
  pendingRequestsCount: number;
  /** Popup hebdo (lot 5) : brouillons READY ou DOUBTFUL à relire. */
  weeklyPopupPendingCount: number;
  /** Parmi eux, ceux que la génération a bloqués (alerte). */
  weeklyPopupDoubtful: number;
  /** Demandes de changement de pseudo en attente (indépendant de la compétition). */
  pendingPseudoCount: number;
  /** Signalements de bug et de message de chat encore ouverts (indépendants de la compétition). */
  openBugReportsCount: number;
  openChatReportsCount: number;
  totalPlayers: number;
  leagues: LeagueOverview[];
};

export type LeagueOverview = { id: string; name: string; memberCount: number };

const EMPTY_COUNTS = {
  pendingValidationCount: 0,
  pendingResolutionCount: 0,
  unidentifiedPlayerCount: 0,
  oldestResolutionAt: null,
  pendingRequestsCount: 0,
  weeklyPopupPendingCount: 0,
  weeklyPopupDoubtful: 0,
};

type CompetitionRow = { id: string; name: string };

export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const supabase = await getServerClient();

  // Une seule compétition ACTIVE à la fois — aucune active ne vide PAS tout
  // l'écran (§8) : les compteurs de file retombent à 0, mais la page reste
  // utile (elle affiche quand même les entrées Gestion des joueurs / Logs).
  // Total d'inscrits/ligues indépendants de la compétition -- calculés dans
  // tous les cas, jamais dans le repli "aucune compétition active".
  const [
    { data: competition },
    totalPlayers,
    leagues,
    { count: pseudoCount },
    { count: bugReportsCount },
    { count: chatReportsCount },
  ] = await Promise.all([
    supabase.from("competitions").select("id, name").eq("status", "ACTIVE").maybeSingle<CompetitionRow>(),
    getTotalPlayers(supabase),
    getLeaguesOverview(supabase),
    supabase.from("pseudo_change_requests").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    supabase.from("bug_reports").select("id", { count: "exact", head: true }).eq("status", "OPEN"),
    supabase.from("chat_message_reports").select("id", { count: "exact", head: true }).eq("status", "OPEN"),
  ]);
  const pendingPseudoCount = pseudoCount ?? 0;
  const openBugReportsCount = bugReportsCount ?? 0;
  const openChatReportsCount = chatReportsCount ?? 0;

  if (!competition) {
    return {
      competitionId: null,
      competitionName: null,
      ...EMPTY_COUNTS,
      pendingPseudoCount,
      openBugReportsCount,
      openChatReportsCount,
      totalPlayers,
      leagues,
    };
  }

  const [
    pendingValidationCount,
    { pendingResolutionCount, unidentifiedPlayerCount, oldestResolutionAt },
    pendingRequestsCount,
    popupCounts,
  ] = await Promise.all([
    getPendingValidationCount(supabase, competition.id),
    getPendingResolutionCount(supabase, competition.id),
    getPendingRequestsCount(supabase),
    getWeeklyPopupPendingCounts(supabase, competition.id),
  ]);

  return {
    competitionId: competition.id,
    competitionName: competition.name,
    pendingValidationCount,
    pendingResolutionCount,
    unidentifiedPlayerCount,
    oldestResolutionAt,
    pendingRequestsCount,
    weeklyPopupPendingCount: popupCounts.pending,
    weeklyPopupDoubtful: popupCounts.doubtful,
    pendingPseudoCount,
    openBugReportsCount,
    openChatReportsCount,
    totalPlayers,
    leagues,
  };
}

// Total d'inscrits (§ vue d'ensemble) : joueurs éligibles seulement (ni
// admins, ni comptes de test).
async function getTotalPlayers(supabase: SupabaseServerClient): Promise<number> {
  const { count } = await supabase.from("users").select("id", { count: "exact", head: true }).match(ELIGIBLE_PLAYER);
  return count ?? 0;
}

// Nombre de membres par ligue (§ vue d'ensemble) : leagues_select_admin /
// league_memberships_select_admin (migration du 06/09/2026) donnent à
// l'admin une visibilité que la RLS de base (migration #16/#17) réserve
// autrement aux seuls membres de chaque ligue.
async function getLeaguesOverview(supabase: SupabaseServerClient): Promise<LeagueOverview[]> {
  const [{ data: leagueRows }, { data: memberRows }] = await Promise.all([
    supabase.from("leagues").select("id, name"),
    supabase.from("league_memberships").select("league_id"),
  ]);

  const memberCountByLeague = new Map<string, number>();
  for (const row of memberRows ?? []) {
    const id = row.league_id as string;
    memberCountByLeague.set(id, (memberCountByLeague.get(id) ?? 0) + 1);
  }

  return (leagueRows ?? [])
    .map((row) => ({
      id: row.id as string,
      name: row.name as string,
      memberCount: memberCountByLeague.get(row.id as string) ?? 0,
    }))
    .sort((a, b) => b.memberCount - a.memberCount || a.name.localeCompare(b.name));
}

// File de validation (§3.1) : paris SOUMIS de la compétition active. Même
// requête que lib/queries/home.ts::getAdminTodo (non réutilisée telle
// quelle : celle-ci ne construit pas de TodoItem, seulement un compte).
async function getPendingValidationCount(
  supabase: SupabaseServerClient,
  competitionId: string
): Promise<number> {
  const { count } = await supabase
    .from("bets")
    .select("id", { count: "exact", head: true })
    .eq("competition_id", competitionId)
    .eq("status", "SUBMITTED");
  return count ?? 0;
}

type ValidatedBetRow = {
  id: string;
  scope: "MATCH" | "SERIES";
  series_id: string;
  match_id: string | null;
  is_calculable: boolean | null;
  structured_player_id: number | null;
  structured_player_name: string | null;
};

// File de résolution (§3.2) : paris VALIDÉS dont l'échéance est PASSÉE
// (public.bet_deadline_open(), via lib/scoring/bet-deadline.ts — B3).
async function getPendingResolutionCount(
  supabase: SupabaseServerClient,
  competitionId: string
): Promise<{ pendingResolutionCount: number; unidentifiedPlayerCount: number; oldestResolutionAt: string | null }> {
  const { data } = await supabase
    .from("bets")
    .select("id, scope, series_id, match_id, is_calculable, structured_player_id, structured_player_name")
    .eq("competition_id", competitionId)
    .eq("status", "VALIDATED");
  const bets = (data ?? []) as ValidatedBetRow[];
  if (bets.length === 0) return { pendingResolutionCount: 0, unidentifiedPlayerCount: 0, oldestResolutionAt: null };

  const deadlines = await computeBetDeadlines(
    supabase,
    bets.map((bet) => ({ id: bet.id, scope: bet.scope, seriesId: bet.series_id, matchId: bet.match_id }))
  );
  const nowMs = Date.now();
  const passed = bets.filter((bet) => {
    const deadline = deadlines.get(bet.id) ?? null;
    return deadline !== null && Date.parse(deadline) <= nowMs;
  });
  return {
    pendingResolutionCount: passed.length,
    unidentifiedPlayerCount: passed.filter(isUnidentifiedPlayerBet).length,
    oldestResolutionAt: passed.map((bet) => deadlines.get(bet.id) as string).sort()[0] ?? null,
  };
}

// File des requêtes (§3.3) : correction_requests EN_ATTENTE, TOUTES
// compétitions confondues (pas de délai limite en V1, 0.2.7 §6 — une requête
// restée en attente sur une compétition archivée doit rester visible ici).
async function getPendingRequestsCount(supabase: SupabaseServerClient): Promise<number> {
  const { count } = await supabase
    .from("correction_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "PENDING");
  return count ?? 0;
}

/** Total en attente affiché sur la carte « À traiter » de l'accueil (toutes les files de la rubrique). */
export function getPendingTotal(data: AdminDashboardData): number {
  return (
    data.pendingValidationCount +
    data.pendingResolutionCount +
    data.pendingRequestsCount +
    data.pendingPseudoCount +
    data.weeklyPopupPendingCount +
    data.openBugReportsCount +
    data.openChatReportsCount
  );
}

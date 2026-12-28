import { getServerClient } from "@/lib/supabase/server";
import { getAllTeams } from "@/lib/queries/teams";
import { loadBetStatLines, type ComboForStatLines } from "@/lib/queries/betStatLines";
import { BET_CATEGORY_OPTIONS, BET_DIFFICULTY_LABELS, type BetCategory, type BetDifficulty } from "@/lib/labels/bets";

// Historique complet des paris RÉSOLUS du joueur connecté, toutes compétitions
// confondues (onglet Stats > Paris de « Mon profil »). Réussi = WON, raté =
// LOST ; les paris encore en attente, refusés ou annulés n'y figurent pas.
// Composant serveur, RLS seule autorité (le joueur lit ses propres paris).

const CATEGORY_LABELS = Object.fromEntries(BET_CATEGORY_OPTIONS.map((option) => [option.value, option.label])) as Record<
  BetCategory,
  string
>;

export type BetHistoryItem = {
  betId: string;
  description: string;
  won: boolean;
  /** Points marqués ; 0 pour un pari raté. */
  points: number;
  /** Date de résolution (ISO) ; null si absente (ancien pari). */
  resolvedAt: string | null;
  categoryLabel: string;
  difficultyLabel: string;
  competitionName: string | null;
  /** « BOS – LAL » ; null pour un pari de série ou un match introuvable. */
  matchLabel: string | null;
  matchAt: string | null;
  /** Vraies stats des joueurs cités ; vide quand on ne les a pas. */
  statLines: string[];
};

type BetRow = {
  id: string;
  description: string;
  status: "WON" | "LOST";
  points_awarded: number | null;
  scored_at: string | null;
  competition_id: string;
  match_id: string | null;
  structured_combo: ComboForStatLines | null;
  validated_category: BetCategory | null;
  proposed_category: BetCategory;
  validated_difficulty: BetDifficulty | null;
  proposed_difficulty: BetDifficulty;
};

export async function getMyBetHistory(): Promise<BetHistoryItem[]> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data } = await supabase
    .from("bets")
    .select(
      "id, description, status, points_awarded, scored_at, competition_id, match_id, structured_combo, validated_category, proposed_category, validated_difficulty, proposed_difficulty"
    )
    .eq("user_id", user.id)
    .in("status", ["WON", "LOST"])
    .order("scored_at", { ascending: false, nullsFirst: false })
    .returns<BetRow[]>();
  const bets = data ?? [];
  if (bets.length === 0) return [];

  const competitionIds = [...new Set(bets.map((bet) => bet.competition_id))];
  const matchIds = [...new Set(bets.flatMap((bet) => (bet.match_id ? [bet.match_id] : [])))];
  const [{ data: competitions }, { data: matches }, teams, statLines] = await Promise.all([
    supabase.from("competitions").select("id, name").in("id", competitionIds),
    supabase.from("matches").select("id, scheduled_at, home_team_id, away_team_id").in("id", matchIds),
    getAllTeams(),
    loadBetStatLines(
      bets.flatMap((bet) => (bet.match_id ? [{ id: bet.id, matchId: bet.match_id, combo: bet.structured_combo }] : []))
    ).catch(() => new Map<string, string[]>()),
  ]);
  const abbrev = new Map(teams.map((team) => [team.id, team.abbreviation]));
  const matchById = new Map((matches ?? []).map((match) => [match.id as string, match]));
  const nameById = new Map((competitions ?? []).map((competition) => [competition.id as string, competition.name as string]));

  return bets.map((bet) => {
    const match = bet.match_id ? matchById.get(bet.match_id) : undefined;
    const home = match && abbrev.get(match.home_team_id as string);
    const away = match && abbrev.get(match.away_team_id as string);
    return {
    matchLabel: home && away ? `${home} – ${away}` : null,
    matchAt: (match?.scheduled_at as string | null) ?? null,
    statLines: statLines.get(bet.id) ?? [],
    betId: bet.id,
    description: bet.description,
    won: bet.status === "WON",
    points: bet.status === "WON" ? (bet.points_awarded ?? 0) : 0,
    resolvedAt: bet.scored_at,
    categoryLabel: CATEGORY_LABELS[bet.validated_category ?? bet.proposed_category] ?? "",
    difficultyLabel: BET_DIFFICULTY_LABELS[bet.validated_difficulty ?? bet.proposed_difficulty] ?? "",
    competitionName: nameById.get(bet.competition_id) ?? null,
    };
  });
}

import { getServerClient } from "@/lib/supabase/server";
import { getActiveCompetition } from "@/lib/cache/commonData";
import { getAllTeams } from "@/lib/queries/teams";
import { COMPETITION_BONUS_LABELS } from "@/lib/history/bonusLabels";
import { cutAtDayBoundary, type MyCompetitionBonus, type MyProno } from "@/lib/history/myPronos";
import { teamNickname } from "@/lib/labels/pronos";

// Mes pronos sur les matchs terminés (onglet Historique) : la compétition
// active d'abord, puis les autres, chacune du plus récent au plus ancien.
// Lecture bornée en base, RLS seule autorité (le joueur lit ses propres pronos).

/** Marge lue au-delà de la page pour finir le jour entamé. */
const DAY_BUFFER = 20;

type Row = {
  id: string;
  competition_id: string;
  scheduled_at: string;
  home_team_id: string | null;
  away_team_id: string | null;
  home_score: number | null;
  away_score: number | null;
  match_predictions: {
    predicted_winner_team_id: string;
    predicted_margin: number;
    points_awarded: number | null;
    scored_at: string | null;
  }[];
};

type History = { pronos: MyProno[]; hasMore: boolean; competitionBonuses: MyCompetitionBonus[] };

const EMPTY: History = { pronos: [], hasMore: false, competitionBonuses: [] };

export async function getMyPronos(count: number): Promise<History> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return EMPTY;

  const active = await getActiveCompetition(supabase);
  const wanted = count + DAY_BUFFER;

  const read = async (limit: number, activeOnly: boolean): Promise<Row[]> => {
    let query = supabase
      .from("matches")
      .select(
        "id, competition_id, scheduled_at, home_team_id, away_team_id, home_score, away_score, match_predictions!inner(predicted_winner_team_id, predicted_margin, points_awarded, scored_at)"
      )
      .eq("status", "FINISHED")
      .not("scheduled_at", "is", null)
      .eq("match_predictions.user_id", user.id)
      .not("match_predictions.predicted_winner_team_id", "is", null)
      .not("match_predictions.predicted_margin", "is", null);
    if (active) query = activeOnly ? query.eq("competition_id", active.id) : query.neq("competition_id", active.id);
    const { data, error } = await query.order("scheduled_at", { ascending: false }).limit(limit).returns<Row[]>();
    if (error) throw new Error(`Historique illisible : ${error.message}`);
    return data ?? [];
  };

  const rows = active ? await read(wanted, true) : [];
  if (rows.length < wanted) rows.push(...(await read(wanted - rows.length, false)));

  // Pronos perso et bonus de compétition : ils comptent dans le total du jour,
  // comme dans le journal de la nuit.
  const [{ data: bets, error: betsError }, { data: extras, error: extrasError }] = await Promise.all([
    supabase
      .from("bets")
      .select("match_id, status, points_awarded")
      .eq("user_id", user.id)
      .not("match_id", "is", null)
      .in("status", ["WON", "LOST", "VALIDATED"])
      .returns<{ match_id: string; status: string; points_awarded: number | null }[]>(),
    supabase
      .from("competition_bonuses")
      .select("competition_id, kind, points, created_at")
      .eq("user_id", user.id)
      .returns<{ competition_id: string; kind: string; points: number; created_at: string }[]>(),
  ]);
  if (betsError) throw new Error(`Historique illisible : ${betsError.message}`);
  if (extrasError) throw new Error(`Historique illisible : ${extrasError.message}`);
  const bonusByMatch = new Map<string, { points: number | null }[]>();
  for (const bet of bets ?? []) {
    const list = bonusByMatch.get(bet.match_id) ?? [];
    list.push({ points: bet.status === "VALIDATED" ? null : (bet.points_awarded ?? 0) });
    bonusByMatch.set(bet.match_id, list);
  }

  // Matchs avec un prono perso mais sans prono sur le score.
  const truncated = rows.length >= wanted;
  const known = new Set(rows.map((r) => r.id));
  const orphanIds = [...bonusByMatch.keys()].filter((id) => !known.has(id));
  if (orphanIds.length > 0) {
    const { data, error } = await supabase
      .from("matches")
      .select("id, competition_id, scheduled_at, home_team_id, away_team_id, home_score, away_score")
      .in("id", orphanIds)
      .eq("status", "FINISHED")
      .not("scheduled_at", "is", null)
      .returns<Omit<Row, "match_predictions">[]>();
    if (error) throw new Error(`Historique illisible : ${error.message}`);
    const rank = (r: { competition_id: string }) => (active && r.competition_id === active.id ? 0 : 1);
    const order = (a: Omit<Row, "match_predictions">, b: Omit<Row, "match_predictions">) =>
      rank(a) - rank(b) || Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at);
    const last = rows[rows.length - 1];
    // Au-delà de ce qui a été lu, ils viendront avec « Voir plus ».
    for (const match of data ?? []) if (!truncated || order(match, last) <= 0) rows.push({ ...match, match_predictions: [] });
    rows.sort(order);
  }
  if (rows.length === 0) return EMPTY;

  const [teams, { data: competitions }] = await Promise.all([
    getAllTeams(),
    supabase
      .from("competitions")
      .select("id, name")
      .in("id", [...new Set(rows.map((r) => r.competition_id))]),
  ]);
  const nickname = new Map(teams.map((t) => [t.id, teamNickname(t.name)]));
  const competitionName = new Map((competitions ?? []).map((c) => [c.id as string, c.name as string]));

  const pronos = rows.map((r): MyProno => {
    const p = r.match_predictions[0] as Row["match_predictions"][number] | undefined;
    // Les noms courts servent à l'affichage et au verdict : même table partout.
    return {
      matchId: r.id,
      scheduledAt: r.scheduled_at,
      competitionName: competitionName.get(r.competition_id) ?? "",
      home: nickname.get(r.home_team_id ?? "") ?? "?",
      away: nickname.get(r.away_team_id ?? "") ?? "?",
      homeScore: r.home_score,
      awayScore: r.away_score,
      predictedWinner: p ? (nickname.get(p.predicted_winner_team_id) ?? "?") : null,
      predictedMargin: p?.predicted_margin ?? null,
      points: p?.scored_at ? (p.points_awarded ?? 0) : null,
      bonus: bonusByMatch.get(r.id),
    };
  });

  const cut = cutAtDayBoundary(pronos, count);
  return {
    pronos: cut.rows,
    hasMore: cut.hasMore,
    competitionBonuses: (extras ?? []).map((b) => ({
      competitionName: competitionName.get(b.competition_id) ?? "",
      label: COMPETITION_BONUS_LABELS[b.kind] ?? b.kind,
      points: b.points,
      createdAt: b.created_at,
    })),
  };
}

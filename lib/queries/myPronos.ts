import { getServerClient } from "@/lib/supabase/server";
import { getActiveCompetition } from "@/lib/cache/commonData";
import { getAllTeams } from "@/lib/queries/teams";
import { cutAtDayBoundary, type MyProno } from "@/lib/history/myPronos";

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

export async function getMyPronos(count: number): Promise<{ pronos: MyProno[]; hasMore: boolean }> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { pronos: [], hasMore: false };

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
  if (rows.length === 0) return { pronos: [], hasMore: false };

  const [teams, { data: competitions }] = await Promise.all([
    getAllTeams(),
    supabase
      .from("competitions")
      .select("id, name")
      .in("id", [...new Set(rows.map((r) => r.competition_id))]),
  ]);
  const abbrev = new Map(teams.map((t) => [t.id, t.abbreviation]));
  const competitionName = new Map((competitions ?? []).map((c) => [c.id as string, c.name as string]));

  const pronos = rows.map((r): MyProno => {
    const p = r.match_predictions[0];
    return {
      matchId: r.id,
      scheduledAt: r.scheduled_at,
      competitionName: competitionName.get(r.competition_id) ?? "",
      home: abbrev.get(r.home_team_id ?? "") ?? "?",
      away: abbrev.get(r.away_team_id ?? "") ?? "?",
      homeScore: r.home_score,
      awayScore: r.away_score,
      predictedWinner: abbrev.get(p.predicted_winner_team_id) ?? "?",
      predictedMargin: p.predicted_margin,
      points: p.scored_at ? (p.points_awarded ?? 0) : null,
    };
  });

  const cut = cutAtDayBoundary(pronos, count);
  return { pronos: cut.rows, hasMore: cut.hasMore };
}

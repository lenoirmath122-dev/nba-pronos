import { getServerClient } from "@/lib/supabase/server";
import { resolveLeagueScope } from "@/lib/queries/leagues";
import { buildWeeklyPoints, weekSnapshotDates, type WeekTotals, type WeeklyPointsRow } from "@/lib/stats/weeklyPoints";
import { weekEndFor } from "@/lib/weekly/standings";

// Évolution des points par semaine du joueur connecté, dans la compétition
// ACTIVE, en général ou dans l'une de ses ligues (`?ligue=`). Source :
// leaderboard_snapshots (un snapshot par jour et par joueur) pour les semaines
// passées, user_scores pour la semaine en cours. Le calcul est dans
// lib/stats/weeklyPoints.ts (pur, testé).
//
// PostgREST plafonne les réponses (1 000 lignes) : si la lecture des snapshots
// de la portée est tronquée, on ne montre que les points du joueur (calculés à
// partir de ses propres snapshots) et on renonce au rang et à la moyenne plutôt
// que d'afficher des chiffres faux.

const ROW_CAP = 1000;

export type PointsEvolutionData = {
  competitionName: string;
  scopeName: string | null;
  rows: WeeklyPointsRow[];
  /** Faux = rang et moyenne de la portée indisponibles (lecture tronquée). */
  hasScopeDetails: boolean;
};

type SnapshotRow = { user_id: string; total_points: number; snapshot_date: string };

export async function getPointsEvolution(leagueId?: string | null): Promise<PointsEvolutionData | null> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: competition } = await supabase
    .from("competitions")
    .select("id, name")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string; name: string }>();
  if (!competition) return null;

  const scope = await resolveLeagueScope(supabase, leagueId);
  const inScope = (id: string) => (scope ? scope.memberUserIds.has(id) : true);

  // Mes snapshots et les semaines figées : donnent les semaines et le jour qui
  // ferme chacune (mêmes frontières que le classement hebdo et le Palmarès).
  const [{ data: mine }, { data: frozen }] = await Promise.all([
    supabase
      .from("leaderboard_snapshots")
      .select("user_id, total_points, snapshot_date")
      .eq("competition_id", competition.id)
      .eq("user_id", user.id)
      .order("snapshot_date", { ascending: true })
      .returns<SnapshotRow[]>(),
    supabase
      .from("weekly_rankings")
      .select("week_end_date, end_snapshot_date")
      .eq("competition_id", competition.id)
      .returns<{ week_end_date: string; end_snapshot_date: string }[]>(),
  ]);
  const mySnapshots = mine ?? [];
  const currentWeek = weekEndFor(Date.now());
  const boundaries = weekSnapshotDates({
    dates: mySnapshots.map((s) => s.snapshot_date),
    frozenEnds: new Map((frozen ?? []).map((w) => [w.week_end_date, w.end_snapshot_date])),
    currentWeekStart: currentWeek,
  });
  const boundaryDates = boundaries.flatMap((w) => (w.date ? [w.date] : []));

  const [{ data: scopeSnapshots }, { data: liveScores }] = await Promise.all([
    boundaryDates.length > 0
      ? supabase
          .from("leaderboard_snapshots")
          .select("user_id, total_points, snapshot_date")
          .eq("competition_id", competition.id)
          .in("snapshot_date", boundaryDates)
          .returns<SnapshotRow[]>()
      : Promise.resolve({ data: [] as SnapshotRow[] }),
    supabase
      .from("user_scores")
      .select("user_id, total_points")
      .eq("competition_id", competition.id)
      .returns<{ user_id: string; total_points: number }[]>(),
  ]);

  const snapshotRows = scopeSnapshots ?? [];
  const live = liveScores ?? [];
  const truncated = snapshotRows.length >= ROW_CAP || live.length >= ROW_CAP;

  const liveTotals = new Map<string, number>();
  for (const row of live) if (truncated ? row.user_id === user.id : inScope(row.user_id)) liveTotals.set(row.user_id, row.total_points);

  // Lecture de la portée tronquée : on se limite à mes propres snapshots.
  const source = truncated ? mySnapshots : snapshotRows.filter((row) => inScope(row.user_id));
  const weeks: WeekTotals[] = boundaries.map(({ weekStart, date }) => ({
    weekStart,
    totals: date
      ? new Map(source.filter((row) => row.snapshot_date === date).map((row) => [row.user_id, row.total_points]))
      : liveTotals,
  }));

  return {
    competitionName: competition.name,
    scopeName: scope?.name ?? null,
    rows: buildWeeklyPoints(user.id, weeks, currentWeek).map((row) =>
      truncated ? { ...row, rank: null, scopeAverage: null } : row
    ),
    hasScopeDetails: !truncated,
  };
}

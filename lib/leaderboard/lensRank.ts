import type { LeaderboardRow, SortKey } from "@/lib/queries/leaderboard";

// Rang propre à la colonne triée (04/12/2026, trois vues du classement
// mobile : Général / Matchs / Bracket). getLeaderboard calcule TOUJOURS le
// rang sur le Total, avec l'ordre de départage officiel ; trié par Bracket,
// la colonne Rang affichait donc 3, 1, 7… dans le désordre. Ici, hors Total,
// le rang est recalculé sur les points de la colonne triée : mêmes points =
// même rang (numérotation sportive 1, 2, 2, 4), sans autre départage. Le
// meilleur reste 1er même en ordre croissant.
//
// La tendance de rang (rankTrend) compare des rangs GÉNÉRAUX d'un jour sur
// l'autre : elle n'a pas de sens pour un rang de colonne, on la retire.

export const LENS_POINTS: Record<SortKey, (row: LeaderboardRow) => number> = {
  total: (row) => row.totalPoints,
  matches: (row) => row.matchesPoints,
  bracket: (row) => row.bracketPoints,
  bets: (row) => row.betsPoints,
  form: (row) => row.formPoints,
  matchesBets: (row) => row.matchesPoints + row.betsPoints,
};

export function applyLensRank(rows: LeaderboardRow[], sortKey: SortKey): LeaderboardRow[] {
  if (sortKey === "total") return rows;
  const points = LENS_POINTS[sortKey];
  const ordered = rows.filter((row) => !row.notRanked).map(points).sort((a, b) => b - a);
  const rankByPoints = new Map<number, number>();
  ordered.forEach((value, index) => {
    if (!rankByPoints.has(value)) rankByPoints.set(value, index + 1);
  });
  return rows.map((row) =>
    row.notRanked ? row : { ...row, rank: rankByPoints.get(points(row))!, rankTrend: null },
  );
}

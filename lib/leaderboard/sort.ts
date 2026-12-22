/**
 * Ordre d'affichage du classement : la colonne active dans le sens demandé,
 * puis, à valeur égale, le rang croissant dans les DEUX sens (sinon trois
 * joueurs à égalité s'affichent 7, 6, 5). Ne modifie jamais le rang lui-même.
 */
export function sortByValueThenRank<T extends { rank: number }>(
  rows: readonly T[],
  value: (row: T) => number,
  direction: "asc" | "desc"
): T[] {
  const sign = direction === "asc" ? -1 : 1;
  return [...rows].sort((a, b) => sign * (value(b) - value(a)) || a.rank - b.rank);
}

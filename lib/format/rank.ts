/** Rang écrit en toutes lettres courtes : « 1er », « 2e »… jamais « #1 ». */
export function formatRank(rank: number): string {
  return rank === 1 ? "1er" : `${rank}e`;
}

/** « 12e sur 20 » ; sans total connu, le rang seul. */
export function formatRankOf(rank: number, total: number | null | undefined): string {
  return total ? `${formatRank(rank)} sur ${total}` : formatRank(rank);
}

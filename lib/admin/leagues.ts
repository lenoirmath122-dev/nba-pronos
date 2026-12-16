// Ligues repérées par l'admin (CHANTIER_REFONTE_ADMIN, lot 6). Seules une
// ligue vide ou composée uniquement de comptes de test peuvent être fermées.

export type LeagueFlag = "empty" | "test" | null;

export function leagueFlag(members: { isTest: boolean }[]): LeagueFlag {
  if (members.length === 0) return "empty";
  return members.every((m) => m.isTest) ? "test" : null;
}

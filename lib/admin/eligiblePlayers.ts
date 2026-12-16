// Joueurs comptés dans les chiffres de l'admin (CHANTIER_REFONTE_ADMIN,
// « Définitions ») : actifs, rôle joueur, hors comptes de test. Seul endroit
// où cette règle est écrite : `.match(ELIGIBLE_PLAYER)` en requête,
// `isEligiblePlayer` sur des lignes déjà lues.

export const ELIGIBLE_PLAYER = { status: "ACTIVE", role: "PLAYER", is_test: false } as const;

export function isEligiblePlayer(user: { status: string; role: string; is_test: boolean }): boolean {
  return (
    user.status === ELIGIBLE_PLAYER.status &&
    user.role === ELIGIBLE_PLAYER.role &&
    user.is_test === ELIGIBLE_PLAYER.is_test
  );
}

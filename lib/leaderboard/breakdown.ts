type ScoreParts = {
  matchesPoints: number;
  betsPoints: number;
  bracketPoints: number;
  bonusPoints: number;
};

export type ScoreTerm = { label: string; points: number };

/**
 * Termes de l'addition affichée dans la ligne dépliée. Leur somme est le Total :
 * la vue user_scores calcule total_points = matchs + bracket + paris + bonus.
 */
export function scoreTerms(row: ScoreParts): ScoreTerm[] {
  const terms: ScoreTerm[] = [
    { label: "Pronos de match", points: row.matchesPoints },
    { label: "Pronos perso", points: row.betsPoints },
    { label: "Bracket", points: row.bracketPoints },
  ];
  // Seul bonus de compétition existant (competition_bonuses, kind XMAS_COMBO).
  if (row.bonusPoints > 0) terms.push({ label: "Combo de Noël", points: row.bonusPoints });
  return terms;
}

// Un brouillon complet compte au coup d'envoi (lib/scoring/recompute.ts) : pour
// les rappels, il est déjà joué.
export function isPlayedPrediction(row: {
  status?: string | null;
  predicted_winner_team_id?: string | null;
  predicted_margin?: number | null;
}): boolean {
  if (row.status !== "DRAFT") return true;
  return row.predicted_winner_team_id != null && row.predicted_margin != null;
}

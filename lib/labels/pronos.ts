// Rappel d'un prono de match en une ligne (« LAL bat BOS de 7 pts »), affiché
// dans la popup de validation (components/ui/ValidatedDialog.tsx) — partagé
// entre la validation d'un prono seul (UpcomingRow) et « Tout valider ».
export function formatPronoRecap(winner: string, loser: string, margin: number): string {
  return `${winner} bat ${loser} de ${margin} pt${margin > 1 ? "s" : ""}`;
}

// Textes de la carte de match (/play) selon l'état du prono.

/** Nom court d'une équipe (« Cleveland Cavaliers » → « Cavaliers »). */
export function teamNickname(name: string): string {
  if (name.endsWith("Trail Blazers")) return "Trail Blazers";
  return name.split(" ").at(-1) ?? name;
}

export const TEAM_FORM_LEGEND = "Traits : cinq derniers matchs, vert gagné, rouge perdu.";
export const MARGIN_NEEDS_WINNER = "Choisis d\u2019abord ton vainqueur.";
export const VALIDATE_NEEDS_MARGIN = "Choisis un écart pour pouvoir valider.";

export function marginQuestion(teamName: string): string {
  return `Les ${teamNickname(teamName)} gagnent de combien\u00a0?`;
}

/** Ce que devient un brouillon enregistré au coup d'envoi : complet, il compte
 *  (lib/scoring/recompute.ts, isPredictionFrozen) ; sans écart, non. */
export function draftNotice(hasMargin: boolean, kickoffTime: string): string {
  return hasMargin
    ? `Même sans validation, il comptera au coup d\u2019envoi, à ${kickoffTime}. D\u2019ici là, tu peux le changer.`
    : "Il manque l\u2019écart : sans lui, ce prono ne comptera pas.";
}

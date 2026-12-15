import type { NotCalculableReason } from "@/lib/ai/notCalculableReason";

/** Motif de non-calcul en clair, pour l'écran admin de validation. */
export const NOT_CALCULABLE_REASON_LABELS: Record<NotCalculableReason, string> = {
  UNKNOWN_TYPE: "type de prono que l'IA ne sait pas calculer",
  ROUTE_MISMATCH: "forme de prono mal reconnue",
  SERIES_SCOPE_UNSUPPORTED: "prono sur une série, non calculable",
  UNSUPPORTED_STAT: "statistique non prise en charge",
  NO_MODEL_FOR_PERIOD: "pas de modèle pour cette période du match",
  AI_INCOMPLETE: "réponse de l'IA incomplète",
  TEAM_UNRESOLVED: "équipe non reconnue",
  AI_COST_CAP: "plafond de dépense IA du jour atteint",
  AI_UNAVAILABLE: "IA injoignable ou en erreur",
  STATS_NO_PREDICTION: "pas assez de stats pour estimer",
  MATCH_CONTEXT_MISSING: "équipes du match introuvables",
  SERIES_CONTEXT_MISSING: "équipes de la série introuvables",
  MATCH_ID_MISSING: "match non précisé",
};

/** Libellé lisible, ou le code brut s'il est inconnu (code ajouté plus tard). */
export function notCalculableReasonLabel(reason: string | null): string | null {
  if (!reason) return null;
  return NOT_CALCULABLE_REASON_LABELS[reason as NotCalculableReason] ?? reason;
}

// Règles de la santé affichée sur l'accueil admin : une ligne verte, le détail
// seulement s'il y a un problème. Fonction pure, testée.

export const AI_SPEND_ALERT_RATIO = 0.8;

export type HealthInput = {
  /** Dernière synchro connue de chaque type. */
  latestSyncs: { label: string; success: boolean; summary: string | null }[];
  /** Quota Highlightly lu aujourd'hui, null sinon. */
  quotaRemaining: number | null;
  lowQuotaThreshold: number;
  aiSpends: { label: string; spentUsd: number; capUsd: number }[];
};

export function healthIssues(input: HealthInput): string[] {
  const issues: string[] = [];
  for (const sync of input.latestSyncs) {
    if (!sync.success) issues.push(`Synchro « ${sync.label} » en échec${sync.summary ? ` : ${sync.summary}` : ""}`);
  }
  if (input.quotaRemaining !== null && input.quotaRemaining <= input.lowQuotaThreshold) {
    issues.push(`Quota Highlightly bas : ${input.quotaRemaining} requête(s) restante(s)`);
  }
  for (const { label, spentUsd, capUsd } of input.aiSpends) {
    if (!Number.isFinite(spentUsd)) issues.push(`Dépense IA (${label}) illisible`);
    else if (spentUsd > capUsd * AI_SPEND_ALERT_RATIO) {
      issues.push(`Dépense IA (${label}) : ${spentUsd.toFixed(2)} $ sur ${capUsd} $`);
    }
  }
  return issues;
}

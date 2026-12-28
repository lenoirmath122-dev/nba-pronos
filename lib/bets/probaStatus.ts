import { parisDateTimeLabel } from "@/lib/dates/paris";

/** Colonnes de `bets` qui disent si la proba d'un pari peut encore bouger. */
export type ProbaStatusRow = {
  status: string;
  is_calculable: boolean | null;
  calculated_proba: number | null;
  is_admin_corrected: boolean;
  validated_by_admin_id: string | null;
  difficulty_fixed_by_admin: boolean;
  initial_proba_at: string | null;
  final_proba_at: string | null;
};

/** Vrai entre la soumission et le recalcul du coup d'envoi. Un pari dont un admin a
 *  fixé la difficulté n'est jamais recalculé : ses points sont déjà définitifs. */
export function isProbaProvisional(bet: ProbaStatusRow): boolean {
  return (
    bet.status === "VALIDATED" &&
    bet.is_calculable === true &&
    bet.calculated_proba !== null &&
    bet.final_proba_at === null &&
    bet.validated_by_admin_id === null &&
    !bet.is_admin_corrected &&
    !bet.difficulty_fixed_by_admin
  );
}

export function probaCalculatedAt(bet: ProbaStatusRow): string | null {
  const at = bet.final_proba_at ?? bet.initial_proba_at;
  return at ? parisDateTimeLabel(at) : null;
}

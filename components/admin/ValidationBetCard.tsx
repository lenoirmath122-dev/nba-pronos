import type { PendingValidationBet } from "@/lib/queries/admin-validation";
import { BET_CATEGORY_OPTIONS, BET_DIFFICULTY_LABELS } from "@/lib/labels/bets";
import { validateBetFormAction, rejectBetFormAction, restructureBetFormAction } from "@/lib/actions/admin-validation";
import { PlayerLink } from "@/components/ui/PlayerLink";
import { RestructureBetButton } from "@/components/admin/RestructureBetButton";
import { notCalculableReasonLabel } from "@/lib/labels/notCalculableReason";
import styles from "./ValidationBetCard.module.css";

// Note (Phase 5 Data NBA, 21/08/2026) : un pari `is_calculable` par l'IA
// n'apparaît plus jamais dans cette file -- update_bet_structuration le
// fait sauter direct en VALIDATED (auto-validation, voir
// AutoValidatedBetCard.tsx pour la correction admin après coup). Un pari
// ici a donc toujours `isCalculable: false` -- la suggestion IA affichée
// pendant la 1re version de cette fonctionnalité (avant l'auto-validation)
// avait été retirée comme code mort.
//
// Réintroduite le 06/09/2026 (GAPS_OUVERTS.md, "formulation période sans
// le mot 'temps'") : `suggestedDifficulty` peut de nouveau être non-null
// ici pour un sous-cas précis ("mène après un quart hors mi-temps puis
// résultat", markNotCalculableWithEstimate() dans structureAndScoreBet.ts)
// -- une estimation basée sur un taux de base HISTORIQUE, pas un calcul
// par match comme l'auto-validation. D'où le texte explicite ci-dessous
// ("estimation générale") plutôt que de laisser croire à un vrai calcul.
// Purement informatif : le <select> Difficulté garde son défaut sur
// `proposedDifficulty` (le pari du joueur), l'admin garde la main.

// Une carte de la file de validation (SPEC_ECRAN_ADMIN_VALIDATION_V0_1 §2) :
// contexte complet sans navigation + 2 formulaires natifs indépendants
// (Valider / Refuser), même patron que MyBetRow (Mes paris) — pas de
// "use client", les <select> fonctionnent nativement sans JS.

type ValidationBetCardProps = {
  bet: PendingValidationBet;
  error?: string;
  notice?: string;
  noticeKind?: "success" | "failure";
  highlighted?: boolean;
  /** Rang de la carte dans la file, repris après l'action. */
  pos: number;
};

export function ValidationBetCard({ bet, error, notice, noticeKind, highlighted, pos }: ValidationBetCardProps) {
  return (
    <li className={highlighted ? `${styles.card} ${styles.highlighted}` : styles.card} aria-current={highlighted ? "true" : undefined}>
      <p className={styles.player}>
        <PlayerLink userId={bet.playerUserId} pseudo={bet.playerPseudo} />
      </p>
      <p className={styles.target}>{bet.targetLabel}</p>
      <p className={styles.description}>{bet.description}</p>

      {bet.suggestedDifficulty !== null && (
        <p className={styles.suggestion}>
          Suggestion IA : difficulté {bet.suggestedDifficulty} — {BET_DIFFICULTY_LABELS[bet.suggestedDifficulty]}{" "}
          (estimation historique générale, pas un calcul par match)
        </p>
      )}

      {bet.notCalculableReason && (
        <p className={styles.reason}>Motif IA : {notCalculableReasonLabel(bet.notCalculableReason)}</p>
      )}

      {error && <p className={styles.error}>{error}</p>}
      {notice && (
        <p className={noticeKind === "success" ? styles.noticeSuccess : styles.noticeFailure} role="status">
          {noticeKind === "success" ? "✓ " : "✗ "}
          {notice}
        </p>
      )}

      {/* Relance de la structuration IA (14/12/2026) : utile après une panne
          (AI_UNAVAILABLE, AI_COST_CAP) ou un correctif. Valide le pari
          automatiquement si l'IA calcule une proba. */}
      <form action={restructureBetFormAction} className={styles.restructureForm}>
        <input type="hidden" name="betId" value={bet.betId} />
        <input type="hidden" name="pos" value={pos} />
        <RestructureBetButton />
      </form>

      <form action={validateBetFormAction} className={styles.validateForm}>
        <input type="hidden" name="betId" value={bet.betId} />
        <input type="hidden" name="pos" value={pos} />

        <label className={styles.field}>
          Catégorie
          <select name="validatedCategory" defaultValue={bet.proposedCategory} className={styles.select}>
            {BET_CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.field}>
          Difficulté
          <select name="validatedDifficulty" defaultValue={bet.suggestedDifficulty ?? bet.proposedDifficulty} className={styles.select}>
            {([1, 2, 3, 4, 5] as const).map((level) => (
              <option key={level} value={level}>
                {level} — {BET_DIFFICULTY_LABELS[level]}
              </option>
            ))}
          </select>
        </label>

        <button type="submit" className={styles.validateButton}>
          Valider
        </button>
      </form>

      <details className={styles.details}>
        <summary className={styles.summary}>Refuser</summary>
        <form action={rejectBetFormAction} className={styles.rejectForm}>
          <input type="hidden" name="betId" value={bet.betId} />
        <input type="hidden" name="pos" value={pos} />
          <label className={styles.field}>
            Motif du refus
            <textarea name="refusalReason" required rows={2} className={styles.textarea} />
          </label>
          <button type="submit" className={styles.rejectButton}>
            Confirmer le refus
          </button>
        </form>
      </details>
    </li>
  );
}

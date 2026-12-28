import Link from "next/link";
import type { PlayAssociatedBet } from "@/lib/queries/play";
import { BET_CATEGORY_OPTIONS } from "@/lib/labels/bets";
import { requestBetCorrectionFormAction } from "@/lib/actions/bet-corrections";
import styles from "./BetBlock.module.css";

// Rendu LECTURE SEULE d'un pari associé — fusion de l'ex-AssociatedBetCard
// (Mes pronos, §11 SPEC_ECRAN_MES_PRONOS) et de l'ex-MyBetRow (Mes paris, §5
// SPEC_ECRAN_MES_PARIS) : TOUS les statuts sont montrés (§11.3/§5), y compris
// annulé et refusé — les masquer donnerait l'impression fausse qu'aucun pari
// n'a existé. Utilisé sur les DEUX onglets dès qu'un pari existe et n'est
// PLUS éditable (statut ≠ DRAFT/SUBMITTED, ou match verrouillé — §3.3 de la
// spec : les deux deadlines coïncident). Le chemin ÉDITABLE (CTA "Parier" /
// InlineBetForm) reste orchestré par l'appelant (UpcomingRow.tsx, ex-
// UpcomingRowForm.tsx avant sa fusion le 14/09/2026), jamais ici.

const STATUS_LABEL: Record<PlayAssociatedBet["status"], string> = {
  DRAFT: "Brouillon",
  SUBMITTED: "Soumis",
  VALIDATED: "Validé",
  REJECTED: "Refusé",
  WON: "Gagné",
  LOST: "Perdu",
  CANCELLED: "Neutralisé",
};

// Vert/rouge réservés au RÉSULTAT du pari (T7) ; annulé = neutralisé (barré +
// grisé), jamais confondu avec un perdu (§5 SPEC_ECRAN_MES_PARIS).
const STATUS_CLASS: Record<PlayAssociatedBet["status"], string> = {
  DRAFT: styles.statusNeutral,
  SUBMITTED: styles.statusNeutral,
  VALIDATED: styles.statusNeutral,
  REJECTED: styles.statusMuted,
  WON: styles.statusWon,
  LOST: styles.statusLost,
  CANCELLED: styles.statusCancelled,
};

/** Pastille de statut seule — réutilisée par la popup des autres joueurs
 *  (OthersOnMatch.tsx, p3-6) pour garder exactement le même code couleur. */
export function BetStatusPill({ status }: { status: PlayAssociatedBet["status"] }) {
  return <span className={`${styles.status} ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** « 15 pts en jeu » / « valait 15 pts » — p3-6 : ce que le pari rapporte
 *  (ou aurait rapporté), absent jusqu'ici tant qu'il n'était pas gagné.
 *  null quand il n'y a rien à dire (gagné : les points réels suffisent ;
 *  refusé/neutralisé/brouillon : rien n'est en jeu). */
export function possiblePointsLabel(
  status: PlayAssociatedBet["status"],
  points: number | null,
  isProvisional = false,
): string | null {
  if (points === null) return null;
  if (status === "SUBMITTED" || status === "VALIDATED") return `${points} pts en jeu${isProvisional ? " (provisoire)" : ""}`;
  if (status === "LOST") return `valait ${points} pts`;
  return null;
}

const CATEGORY_LABEL =Object.fromEntries(BET_CATEGORY_OPTIONS.map((o) => [o.value, o.label])) as Record<
  PlayAssociatedBet["category"],
  string
>;

type BetBlockProps = {
  bet: PlayAssociatedBet;
  /** Onglet d'origine, pour rediriger au bon endroit après la requête de
   *  correction (§2.1 de la spec : ce mécanisme n'existait pas avant la
   *  fusion, le pari vivait toujours sur le même écran fixe). */
  returnTo: string;
  forceOpenCorrection?: boolean;
  correctionError?: string;
  /** Masque énoncé, statut et points (déjà affichés par la zone « Mon pari »
   *  de LockedRow) : ne reste que motif, proba, correction. */
  hideSummary?: boolean;
};

export function BetBlock({ bet, returnTo, forceOpenCorrection = false, correctionError, hideSummary = false }: BetBlockProps) {
  const isCancelled = bet.status === "CANCELLED";
  const possiblePoints = possiblePointsLabel(bet.status, bet.pointsAtStake, bet.isProbaProvisional);

  return (
    <div className={styles.card}>
      {!hideSummary && (
        <>
          <p className={isCancelled ? `${styles.description} ${styles.descriptionCancelled}` : styles.description}>
            {bet.description}
          </p>
          {/* Catégorie/difficulté seulement une fois fixées (IA ou admin) : le
              joueur ne les choisit plus, la valeur « proposée » est neutre. */}
          {bet.isDifficultyValidated && (
            <span className={styles.meta}>
              {CATEGORY_LABEL[bet.category]} · difficulté {bet.difficulty}
            </span>
          )}
          <BetStatusPill status={bet.status} />
          {bet.pointsAwarded !== null && <span className={styles.points}>{bet.pointsAwarded} pts</span>}
          {possiblePoints && <span className={styles.meta}>{possiblePoints}</span>}
        </>
      )}
      {bet.isCalculable && bet.status !== "DRAFT" && bet.status !== "SUBMITTED" && bet.calculatedProba !== null && (
        <span className={styles.aiProba}>
          Proba calculée : {Math.round(bet.calculatedProba * 100)}% (palier {bet.suggestedDifficulty})
          {bet.probaCalculatedAt && ` · calculée le ${bet.probaCalculatedAt}`}
          {bet.status === "VALIDATED" &&
            (bet.isProbaProvisional ? " · provisoire, recalculée au coup d'envoi" : " · définitive")}
        </span>
      )}

      {bet.status === "REJECTED" && bet.refusalReason && <p className={styles.reason}>Motif du refus : {bet.refusalReason}</p>}
      {bet.reproposeHref && (
        <Link href={bet.reproposeHref} className={styles.editLink}>
          Reproposer
        </Link>
      )}
      {(bet.status === "WON" || bet.status === "LOST" || bet.status === "CANCELLED") && bet.resolutionReason && (
        <p className={styles.reason}>{bet.resolutionReason}</p>
      )}
      {bet.isAdminCorrected && <span className={styles.correctedBadge}>Corrigé par un admin</span>}

      {bet.isForgottenResolution && (
        <BetCorrectionForm
          betId={bet.betId}
          returnTo={returnTo}
          correctionRequest={bet.correctionRequest}
          forceOpen={forceOpenCorrection}
          error={correctionError}
        />
      )}
    </div>
  );
}

type BetCorrectionFormProps = {
  betId: string;
  returnTo: string;
  correctionRequest: PlayAssociatedBet["correctionRequest"];
  forceOpen: boolean;
  error?: string;
};

function BetCorrectionForm({ betId, returnTo, correctionRequest, forceOpen, error }: BetCorrectionFormProps) {
  // Une requête PENDING bloque déjà côté base (migration #11) — on évite ici
  // de proposer un second dépôt qui échouerait forcément.
  if (correctionRequest?.status === "PENDING") {
    return <p className={styles.pending}>Requête en attente.</p>;
  }

  return (
    <details className={styles.details} open={forceOpen}>
      <summary className={styles.summary}>Signaler à un admin</summary>

      {/* p1-20 (feuille de route Phase 1) : même patron que
          CorrectionRequestForm.tsx côté prono -- avant ce correctif, une
          requête refusée redevenait silencieusement invisible dès que son
          statut PENDING passait à REJECTED (le formulaire se rouvrait sans
          jamais dire pourquoi la précédente avait échoué). PROCESSED n'a
          pas besoin de message dédié : le statut/resolutionReason du pari
          lui-même reflète déjà le résultat de la correction. */}
      {correctionRequest?.status === "REJECTED" && (
        <p className={styles.rejected}>Requête refusée : {correctionRequest.adminReason}</p>
      )}
      {error && <p className={styles.error}>{error}</p>}

      <form action={requestBetCorrectionFormAction} className={styles.form}>
        <input type="hidden" name="betId" value={betId} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <label className={styles.field}>
          Motif
          <textarea name="justification" required rows={2} maxLength={2000} className={styles.textarea} />
        </label>
        <button type="submit" className={styles.submit}>
          Envoyer
        </button>
      </form>
    </details>
  );
}

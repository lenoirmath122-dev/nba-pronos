"use client";

import { usePersonalBets } from "@/components/competitions/PersonalBets";
import { useEffect, useId, useState, useTransition } from "react";
import type { PlayAssociatedBet } from "@/lib/queries/play";
import { submitBet } from "@/lib/actions/bets";
import { useIsAuthenticated, useRequireAuth } from "@/components/auth/AuthGateProvider";
import { useUnsavedGuard } from "@/lib/hooks/useUnsavedGuard";
import { requestBadgeCheck } from "@/lib/badges/checkRequest";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { useValidatedDialog } from "@/components/ui/ValidatedDialog";
import { EyeIcon } from "@/components/icons/play-icons";
import { ReopenBetButton } from "./ReopenBetButton";
import { PlayerNotInMatchConfirm } from "@/components/bets/PlayerNotInMatchConfirm";
import { VagueBetConfirm } from "@/components/bets/VagueBetConfirm";
import { validatedBetDialog, PENDING_ADMIN_TOAST } from "@/components/bets/validatedBetDialog";
import { possiblePointsLabel } from "./BetBlock";
import styles from "./MatchBetZone.module.css";
import broadcast from "./BroadcastButton.module.css";

// Zone « Mon pari » en bas des cartes de match (Mes pronos : UpcomingRow ;
// Résultats : LockedRow en lecture seule). Remplace le déclencheur « Proposer
// un pari » (InlineBetForm en popup) de la carte Jouer : la saisie se fait
// directement ici et appelle la même server action (submitBet) avec la même
// logique (confirmation « joueur absent du match », popup/toast de retour).
// Quatre états : ouvert (saisie), soumis (lecture), fermé sans pari.

type Props = {
  matchId: string;
  seriesId: string;
  /** Pari du joueur sur ce match (tout statut) ; un DRAFT préremplit la saisie. */
  bet: PlayAssociatedBet | null;
  /** null = pari possible. Sinon, raison affichée dans le champ désactivé. */
  closedMessage: string | null;
  /** Coup d’envoi (ISO) : gardé avec l’action d’un visiteur pour dire « trop tard » au retour. */
  closesAt?: string;
  /** Carte verrouillée (Résultats) : libellé du méta « verrouillé » seul. */
  locked?: boolean;
  /** Nom court d'une des deux équipes, pour le placeholder. */
  placeholderTeam: string;
  /** Maximum du barème des paris de la compétition. */
  maxPoints: number;
  onViewOthers: () => void;
};

type LocalSubmission = {
  betId: string;
  description: string;
  validated: boolean;
  points: number | null;
};

type TagKind = "win" | "loss" | "dashed";

function statusTag(bet: PlayAssociatedBet | null): {
  label: string;
  kind: TagKind;
} {
  if (!bet) return { label: "En analyse", kind: "dashed" };
  switch (bet.status) {
    case "VALIDATED":
      return { label: "Validé", kind: "win" };
    case "WON":
      return { label: "Gagné", kind: "win" };
    case "LOST":
      return { label: "Perdu", kind: "loss" };
    case "REJECTED":
      return { label: "Refusé", kind: "loss" };
    case "CANCELLED":
      return { label: "Neutralisé", kind: "dashed" };
    default:
      return { label: "En attente", kind: "dashed" };
  }
}

function pointsTag(bet: PlayAssociatedBet): string | null {
  if (bet.status === "WON") return bet.pointsAwarded === null ? null : `+${bet.pointsAwarded} pts`;
  return possiblePointsLabel(bet.status, bet.pointsAtStake, bet.isProbaProvisional);
}

export function MatchBetZone({
  matchId,
  seriesId,
  bet,
  closedMessage,
  closesAt,
  locked = false,
  placeholderTeam,
  maxPoints,
  onViewOthers,
}: Props) {
  const draft = bet?.status === "DRAFT" ? bet : null;
  const serverSubmitted = bet && bet.status !== "DRAFT" ? bet : null;

  const [description, setDescription] = useState(draft?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [notInMatch, setNotInMatch] = useState<string | null>(null);
  const [vagueBet, setVagueBet] = useState<string | null>(null);
  const [draftBetId, setDraftBetId] = useState<string | null>(draft?.betId ?? null);
  // Soumission réussie pas encore reflétée par les données serveur : la carte
  // passe tout de suite à l'état « soumis » sans attendre le rafraîchissement.
  const [local, setLocal] = useState<LocalSubmission | null>(null);
  // Pari rouvert (« Modifier mon pari ») pas encore reflété par les données
  // serveur : force l'état ouvert en attendant le rafraîchissement.
  const [reopened, setReopened] = useState(false);
  const [reopenUsed, setReopenUsed] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const showToast = useToast();
  const requireAuth = useRequireAuth();
  const authenticated = useIsAuthenticated();
  const showValidated = useValidatedDialog();
  const { markDirty, clearDirty } = useUnsavedGuard(`bet:${matchId}`);
  const fieldId = useId();
  const personalBets = usePersonalBets();

  const isOpen = closedMessage === null && (reopened || (!serverSubmitted && !local));
  const empty = description.trim().length === 0;

  useEffect(() => {
    if (authenticated && isOpen && description !== (draft?.description ?? "")) markDirty();
    else clearDirty();
  }, [authenticated, isOpen, description, draft?.description, markDirty, clearDirty]);

  useEffect(() => () => clearDirty(), [clearDirty]);

  function handleSubmit(confirmPlayerNotInMatch = false, confirmVagueBet = false) {
    if (!authenticated) {
      requireAuth({ type: "bet", payload: closesAt ? { matchId, closesAt: Date.parse(closesAt) } : { matchId } });
      return;
    }
    setError(null);
    startTransition(async () => {
      const payload = {
        betId: draftBetId ?? undefined,
        scope: "MATCH" as const,
        seriesId,
        matchId,
        description,
      };
      const result = await submitBet({ ...payload, confirmPlayerNotInMatch, confirmVagueBet });
      if (result.success && "playerNotInMatch" in result) {
        clearDirty();
        setDraftBetId(result.betId);
        setNotInMatch(result.playerNotInMatch);
        return;
      }
      if (result.success && "vagueBet" in result) {
        clearDirty();
        setDraftBetId(result.betId);
        setVagueBet(result.vagueBet);
        return;
      }
      setNotInMatch(null);
      setVagueBet(null);
      if (!result.success) {
        setError(result.error);
        return;
      }
      clearDirty();
      requestBadgeCheck();
      const validated = result.outcome === "VALIDATED";
      if (validated) showValidated(validatedBetDialog(payload.description, result.probaPct, result.points));
      else showToast(PENDING_ADMIN_TOAST);
      setReopened(false);
      setLocal({
        betId: result.betId,
        description: payload.description,
        validated,
        points: validated ? result.points : null,
      });
    });
  }

  function handleReopened(betId: string) {
    const previous = serverSubmitted?.description ?? local?.description ?? "";
    setLocal(null);
    setDescription(previous);
    setDraftBetId(betId);
    setReopened(true);
    setReopenUsed(true);
  }

  // Bouton « incrustation télé » (comme « Stats des équipes ») ; le nom
  // accessible garde la formulation complète.
  const othersButton = (
    <button
      type="button"
      className={`${broadcast.button} ${styles.action}`}
      onClick={onViewOthers}
      aria-label="Voir les pronos des autres"
    >
      <EyeIcon size={13} />
      Pronos des autres
    </button>
  );

  // Pronos perso coupés : rien à proposer (un prono existant reste affiché).
  if (!personalBets && !bet && !local) return null;

  if (isOpen) {
    return (
      <div className={styles.zone}>
        <div className={styles.head}>
          <label htmlFor={fieldId} className={styles.label}>
            3 · Bonus facultatif : ton prono perso
          </label>
          <span className={styles.meta}>jusqu&rsquo;à {maxPoints} pts</span>
        </div>
        <textarea
          id={fieldId}
          className={styles.textarea}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={`Ex. Les ${placeholderTeam} prennent plus de 45 rebonds`}
          rows={3}
          maxLength={2000}
          disabled={isPending}
        />
        <p className={styles.hint}>
          Un joueur, une stat, un seuil. Évalué par l&rsquo;IA : 0 point si c&rsquo;est raté, jamais de pénalité.
          {/* Modification unique : plus vraie une fois le prono rouvert. */}
          {!reopened && " Tu pourras le modifier une fois avant le coup d’envoi."}
        </p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {notInMatch ? (
          <PlayerNotInMatchConfirm
            playerName={notInMatch}
            isPending={isPending}
            onEdit={() => {
              setNotInMatch(null);
              setVagueBet(null);
              document.getElementById(fieldId)?.focus();
            }}
            onConfirm={() => handleSubmit(true)}
          />
        ) : vagueBet ? (
          <VagueBetConfirm
            question={vagueBet}
            isPending={isPending}
            onEdit={() => {
              setNotInMatch(null);
              setVagueBet(null);
              document.getElementById(fieldId)?.focus();
            }}
            onConfirm={() => handleSubmit(false, true)}
          />
        ) : (
          <button type="button" className={styles.primary} onClick={() => handleSubmit()} disabled={isPending || empty}>
            {isPending ? (
              <>
                <Spinner size="sm" />
                Analyse du prono…
              </>
            ) : (
              "Envoyer mon prono bonus"
            )}
          </button>
        )}
      </div>
    );
  }

  if (serverSubmitted || local) {
    const statement = serverSubmitted?.description ?? local?.description ?? "";
    const status =
      serverSubmitted === null && local?.validated
        ? { label: "Validé", kind: "win" as const }
        : statusTag(serverSubmitted);
    const levelTag =
      serverSubmitted === null
        ? local?.validated
          ? null
          : "Niv. en calcul…"
        : serverSubmitted.status === "REJECTED" || serverSubmitted.status === "CANCELLED"
          ? null
          : serverSubmitted.isDifficultyValidated
            ? `Niv. ${serverSubmitted.difficulty}`
            : "Niv. en calcul…";
    const points = serverSubmitted
      ? pointsTag(serverSubmitted)
      : local?.points != null
        ? `${local.points} pts en jeu`
        : null;
    const reason =
      serverSubmitted && ["WON", "LOST", "CANCELLED"].includes(serverSubmitted.status)
        ? serverSubmitted.resolutionReason
        : null;
    // Pari encore modifiable (modification unique pas consommée, coup d'envoi
    // pas passé) : pas de bouton « Paris des autres », sinon on pourrait les
    // lire puis réécrire le sien. Même règle côté SQL (bet_is_public).
    const stillModifiable =
      !locked &&
      closedMessage === null &&
      !reopenUsed &&
      (serverSubmitted ? serverSubmitted.othersBetsHidden : local !== null);
    const reopenBetId = reopenUsed ? null : serverSubmitted?.canReopen ? serverSubmitted.betId : local?.validated && !locked ? local.betId : null;
    const statusClass =
      status.kind === "win" ? styles.statusWin : status.kind === "loss" ? styles.statusLoss : styles.statusPending;
    const ticketClass =
      status.kind === "win" ? styles.ticketWin : status.kind === "loss" ? styles.ticketLoss : styles.ticketPending;
    // Niveau pas encore fixé : les points dépendent du niveau, on ne les
    // annonce pas encore (et la ligne tient sur une seule ligne en mobile).
    const levelPending = levelTag === "Niv. en calcul…";
    const metaParts = [levelPending ? "niveau en calcul" : levelTag, levelPending ? null : points].filter(Boolean);

    // Variante « ticket » (19/11/2026) : statut, niveau et points sur une ligne
    // en Oswald dans l'en-tête ; énoncé seul avec un filet de la couleur du
    // statut ; actions en boutons « incrustation télé » (comme « Stats des
    // équipes ») côte à côte, à parts égales.
    return (
      <div className={styles.zone}>
        <div className={styles.head}>
          <span className={styles.label}>Mon bonus</span>
          <span className={styles.metaCaps}>
            <span className={statusClass}>{status.label}</span>
            {metaParts.length > 0 && <> · {metaParts.join(" · ")}</>}
          </span>
        </div>
        <div className={`${styles.ticket} ${ticketClass}`}>
          <p className={styles.statement}>{statement}</p>
          {reason && <p className={styles.reason}>{reason}</p>}
        </div>
        {reopenError && (
          <p className={styles.error} role="alert">
            {reopenError}
          </p>
        )}
        {stillModifiable && (
          <p className={styles.hint}>
            {/* Pas encore validé : aucun bouton « Modifier » à l'écran. */}
            {reopenBetId === null
              ? "Niveau en calcul : tu pourras modifier ton bonus, une seule fois, quand il sera fixé. Vainqueurs des autres visibles dès ton prono de match validé."
              : "Vainqueurs des autres visibles dès ton prono de match validé ; leurs pronos perso au coup d’envoi, ou après ta modification."}
          </p>
        )}
        {(!stillModifiable || (reopenBetId && closedMessage === null)) && (
          <div className={styles.actions}>
            {!stillModifiable && othersButton}
            {reopenBetId && closedMessage === null && (
              <ReopenBetButton betId={reopenBetId} onReopened={handleReopened} onError={setReopenError} />
            )}
          </div>
        )}
      </div>
    );
  }

  // Fermé sans pari (Résultats, ou quota atteint) : même grammaire « ticket »
  // que le pari soumis, en neutre (filet pointillé), au lieu d'un champ grisé.
  return (
    <div className={styles.zone}>
      <div className={styles.head}>
        <span className={`${styles.label} ${styles.labelClosed}`}>Mon bonus</span>
        <span className={styles.metaCaps}>pronos fermés</span>
      </div>
      <div className={`${styles.ticket} ${styles.ticketPending}`}>
        <p className={styles.closedText}>
          {locked || closedMessage === null ? "Tu n’as pas posé de prono sur ce match." : closedMessage}
        </p>
      </div>
      <div className={styles.actions}>
        {othersButton}
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useUnsavedGuard } from "@/lib/hooks/useUnsavedGuard";
import { saveMatchPredictionDraft, validateMatchPrediction, type ActionResult } from "@/lib/actions/matches";
import type { UpcomingMatchRow } from "@/lib/queries/play";
import { requestBadgeCheck } from "@/lib/badges/checkRequest";
import { useIsAuthenticated, useRequireAuth } from "@/components/auth/AuthGateProvider";
import { emitTourEvent, TOUR_EVENTS } from "@/lib/tour/steps";
import { createDraftQueue, type DraftStatus } from "@/lib/play/draftQueue";
import { noteAutoSave, registerDraftFlush } from "@/lib/play/pendingDrafts";

// État + actions du formulaire de prono d'un match à venir. Le brouillon
// s'enregistre tout seul (chantier habillage, lot 2) ; la validation reste un
// geste du joueur, définitif. Un invité n'écrit rien. Le RETOUR visuel après
// validation reste à la charge de l'appelant (`onValidated`).

export type ValidatedPick = { winnerTeamId: string; margin: number };

export const AUTO_SAVE_DELAY_MS = 700;

const SAVE_ERROR = "Impossible d'enregistrer le brouillon.";

/** Un échec réseau/serveur imprévu remonte comme une exception : on le ramène
 *  au même message que l'échec « normal » de l'action plutôt que de laisser
 *  l'erreur partir vers la frontière d'erreur de la page. */
async function safely(call: () => Promise<ActionResult>, fallbackError: string): Promise<ActionResult> {
  try {
    return await call();
  } catch {
    return { success: false, error: fallbackError };
  }
}

export function useMatchPronoForm(match: UpcomingMatchRow, onValidated: (pick: ValidatedPick) => void) {
  const { markDirty, clearDirty } = useUnsavedGuard(match.matchId);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showValidateConfirm, setShowValidateConfirm] = useState(false);
  const requireAuth = useRequireAuth();
  const authenticated = useIsAuthenticated();

  const [winner, setWinner] = useState<string | null>(match.myWinnerTeamId);
  const [margin, setMargin] = useState<number | null>(match.myMargin);
  const [draftStatus, setDraftStatus] = useState<DraftStatus>("idle");
  const [draftError, setDraftError] = useState<string | null>(null);

  const isReadOnly = match.viewStatus === "VALIDATED";
  const isComplete = winner !== null && margin !== null;

  const [queue] = useState(() =>
    createDraftQueue({
      initial: { winner: match.myWinnerTeamId, margin: match.myMargin },
      save: (value) => {
        noteAutoSave();
        return safely(
          () =>
            saveMatchPredictionDraft({
              matchId: match.matchId,
              predictedWinnerTeamId: value.winner,
              predictedMargin: value.margin,
            }),
          SAVE_ERROR
        );
      },
      onStatus: (status, message) => {
        setDraftStatus(status);
        setDraftError(message);
      },
    })
  );

  // Le repère « non enregistré » ne tombe qu'après la dernière écriture.
  const flush = useCallback(async () => {
    const ok = await queue.flush();
    if (ok && !queue.isDirty()) clearDirty();
    return ok;
  }, [queue, clearDirty]);
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });

  const canSave = authenticated && !isReadOnly;

  useEffect(() => {
    if (!canSave) return;
    return registerDraftFlush(() => flushRef.current());
  }, [canSave]);

  useEffect(() => {
    queue.set({ winner, margin });
    // Invité : rien à protéger (rien ne sera enregistré), pas d'alerte de sortie.
    if (!canSave || !queue.isDirty()) {
      clearDirty();
      return;
    }
    markDirty();
    const timer = setTimeout(() => void flushRef.current(), AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [winner, margin, canSave, queue, markDirty, clearDirty]);

  // Carte quittée avant le délai (changement d'onglet) : on écrit tout de suite.
  useEffect(
    () => () => {
      if (queue.isDirty()) void flushRef.current();
    },
    [queue]
  );

  // Saisie modifiée : « enregistré » ne vaut plus jusqu'à la prochaine écriture.
  function selectTeam(teamId: string) {
    if (isReadOnly || teamId === winner) return;
    setDraftStatus("idle");
    setWinner(teamId);
  }

  function changeMargin(next: number | null) {
    if (next !== margin) setDraftStatus("idle");
    setMargin(next);
  }

  const askAccount = () =>
    requireAuth({ type: "predict", payload: { matchId: match.matchId, closesAt: Date.parse(match.scheduledAt) } });

  function validate() {
    if (!authenticated) {
      emitTourEvent(TOUR_EVENTS.guestValidateAttempt);
      askAccount();
      return;
    }
    setError(null);
    startTransition(async () => {
      queue.set({ winner, margin });
      // Attend l'écriture en cours, puis écrit la dernière valeur au besoin.
      if (!(await flush())) {
        setShowValidateConfirm(false);
        return;
      }
      const result = await safely(() => validateMatchPrediction(match.matchId), "Impossible de valider ce prono.");
      setShowValidateConfirm(false);
      if (!result.success) {
        setError(result.error);
        return;
      }
      clearDirty();
      if (winner !== null && margin !== null) onValidated({ winnerTeamId: winner, margin });
      requestBadgeCheck();
    });
  }

  // Ce qui est à l'écran correspond-il à ce qui est enregistré ?
  const isUnsaved = winner !== match.myWinnerTeamId || margin !== match.myMargin;

  return {
    winner,
    margin,
    setMargin: changeMargin,
    selectTeam,
    isReadOnly,
    isComplete,
    isUnsaved,
    isPending,
    error,
    draftStatus,
    draftError,
    retryDraft: () => void flush(),
    showValidateConfirm,
    setShowValidateConfirm,
    validate,
  };
}

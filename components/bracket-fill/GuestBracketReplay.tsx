"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveBracketPick } from "@/lib/actions/bracket-fill";
import type { BracketFillData } from "@/lib/queries/bracket-fill";
import { decideReplay, picksInSaveOrder } from "@/lib/bracketFill/guestDraft";
import { useBracketDraft } from "./useBracketDraft";
import styles from "./FillPosterView.module.css";

// Reprise du bracket invité par un joueur connecté (28/11/2026,
// CHANTIER_BRACKET_INVITE.md). Enregistre les choix du navigateur dans l'ordre
// des tours (saveBracketPick refuse une demie tant que ses quarts ne sont pas
// en base), puis laisse le joueur valider LUI-MÊME : jamais de validateBracket
// ici.
// - Retour de « Valider » (?reprise=bracket) : enregistrement automatique.
// - Connecté autrement avec un brouillon sur l'appareil : on demande, le
//   brouillon peut être celui de quelqu'un d'autre.
// - Compte qui a déjà des choix en base (décision de l'utilisateur,
//   28/11/2026) : on garde le bracket en base et on le dit au joueur.
// Le brouillon n'est effacé qu'une fois TOUS les choix enregistrés.

type Status = "idle" | "offer" | "saving" | "saved" | "failed" | "kept";

type GuestBracketReplayProps = {
  data: BracketFillData;
  competitionId: string;
  /** Retour de « Valider » après connexion ou inscription. */
  requested: boolean;
  /** Pendant l'enregistrement, l'arbre et « Valider » sont bloqués. */
  onBusyChange: (busy: boolean) => void;
};

export function GuestBracketReplay({ data, competitionId, requested, onBusyChange }: GuestBracketReplayProps) {
  const router = useRouter();
  const { picks, scores, replayStarted, markStarted, clear } = useBracketDraft(competitionId);
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const startedRef = useRef(false);

  const hasDraft = Object.keys(picks).length > 0;

  function savedWinners(): Record<string, string | null> {
    return Object.fromEntries(data.rounds.flatMap((r) => r.series.map((s) => [s.seriesId, s.myPick.winnerTeamId])));
  }

  async function run() {
    const saved = savedWinners();
    // Jamais par-dessus un choix déjà en base.
    const todo = picksInSaveOrder(data.rounds, picks, scores).filter((pick) => !saved[pick.seriesId]);
    setStatus("saving");
    setProgress({ done: 0, total: todo.length });
    onBusyChange(true);
    markStarted();
    let failed = false;
    let offline = false;
    try {
      for (const [index, pick] of todo.entries()) {
        // Un choix refusé n'empêche pas d'enregistrer les autres.
        const result = await saveBracketPick(pick);
        if (!result.success) failed = true;
        setProgress({ done: index + 1, total: todo.length });
      }
    } catch {
      // Coupure réseau : le brouillon reste, le joueur peut réessayer.
      failed = true;
      offline = true;
    }
    if (!failed) clear();
    // Même transition que le rafraîchissement : « enregistrés » n'apparaît
    // qu'avec l'arbre rempli, pas au-dessus d'un arbre encore vide.
    startTransition(() => {
      if (!offline) router.refresh();
      onBusyChange(false);
      setStatus(failed ? "failed" : "saved");
    });
  }

  useEffect(() => {
    if (!hasDraft) return;
    // Garde dans le minuteur (pas dans l'effet) : en mode strict, le 1er
    // minuteur est annulé et c'est le 2e qui doit partir.
    const timer = window.setTimeout(() => {
      if (startedRef.current) return;
      startedRef.current = true;
      const decision = decideReplay(savedWinners(), picks, { requested, replayStarted });
      if (decision === "save") void run();
      else if (decision === "offer") setStatus("offer");
      else {
        clear();
        setStatus("kept");
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // Les fonctions lisent les props du rendu courant ; seul le premier passage compte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDraft]);

  function discard() {
    clear();
    setStatus("idle");
  }

  if (status === "offer") {
    return (
      <div className={styles.notice} role="status">
        <span>Un bracket a été commencé sans compte sur cet appareil. C&rsquo;est le tien ?</span>
        <button type="button" className={styles.noticeButton} onClick={() => void run()}>
          Reprendre ces choix
        </button>
        <button type="button" className={styles.noticeButton} onClick={discard}>
          Les effacer
        </button>
      </div>
    );
  }
  if (status === "kept") {
    return (
      <p className={styles.notice} role="status">
        Tu avais déjà un bracket sur ce compte : on garde celui-ci. Tes choix faits sans compte ne sont pas repris.
      </p>
    );
  }
  if (status === "saving") {
    return (
      <p className={styles.notice} role="status">
        Enregistrement de tes choix… {progress.done}/{progress.total}
      </p>
    );
  }
  if (status === "saved") {
    return (
      <p className={styles.notice} role="status">
        Tes choix sont enregistrés. Vérifie-les, puis valide ton bracket.
      </p>
    );
  }
  if (status === "failed") {
    return (
      <div className={styles.notice} role="alert">
        <span>Une partie de tes choix n&rsquo;a pas pu être enregistrée. Réessaie, ou complète ton bracket toi-même.</span>
        <button type="button" className={styles.noticeButton} onClick={() => void run()}>
          Réessayer
        </button>
      </div>
    );
  }
  return null;
}

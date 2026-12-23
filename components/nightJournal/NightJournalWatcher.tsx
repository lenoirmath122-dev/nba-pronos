"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useIsValidatedDialogOpen } from "@/components/ui/ValidatedDialog";
import { useIsGuidedTourOpen, useIsOnboardingGuideOpen, useSetNightJournalPhase } from "@/components/weeklyPopup/WeeklyPopupProvider";
import { journalSourceFromSearch, type JournalSource } from "@/lib/nightJournal/notifyText";
import { NightJournalPopup } from "./NightJournalPopup";
import { setJournalReopener } from "./reopenStore";
import { rpcSource } from "./rpcSource";
import type { NightJournalPayload, NightJournalSource } from "./types";

// Popup « Le Journal de la nuit » : passe en premier parmi les popups
// éditoriales (WeeklyPopupProvider) et remplace la popup « depuis ta dernière
// visite ». Source de données injectable : RPC `current_night_journal` par défaut (Lot 1c), exemple (`sampleSource`) pour l'aperçu et les tests.
// Désactivé par défaut (`enabled`, piloté par NIGHT_JOURNAL_ENABLED côté serveur).
//
// Une fois fermé (quelle que soit la voie), le Journal ne revient pas dans la
// session ; « vu » en base viendra avec la source RPC (`markSeen`).

const INITIAL_DELAY_MS = 800;
// Coupe-circuit posé par les tests e2e, comme les autres popups.
const DISABLED_STORAGE_KEY = "night-journal:disabled";
const SEEN_SESSION_PREFIX = "night-journal:seen:";

/**
 * Lien profond d'une notification (`?journal=push|email`, Lot 4) : lu une fois, puis retiré de
 * l'adresse pour qu'un rechargement ne rouvre pas la popup. Ouvre le Journal même déjà vu
 * dans la session ou hors fenêtre d'affichage automatique.
 */
function takeDeepLink(): JournalSource | null {
  try {
    const source = journalSourceFromSearch(window.location.search);
    if (!source) return null;
    const url = new URL(window.location.href);
    url.searchParams.delete("journal");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    return source;
  } catch {
    return null;
  }
}

function isDisabled(): boolean {
  try {
    return window.localStorage.getItem(DISABLED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
function seenKey(p: NightJournalPayload) {
  return `${SEEN_SESSION_PREFIX}${p.view.editionId}:${p.view.version}`;
}
function seenThisSession(p: NightJournalPayload): boolean {
  try {
    return window.sessionStorage.getItem(seenKey(p)) === "1";
  } catch {
    return false;
  }
}

export function NightJournalWatcher({ enabled, source = rpcSource }: { enabled: boolean; source?: NightJournalSource }) {
  const [pending, setPending] = useState<NightJournalPayload | null>(null);
  const openedFromRef = useRef<JournalSource | "history" | null>(null);
  // Demandé par le joueur (lien de notification, « Revoir ») : n'attend ni le
  // guide ni le guide d'arrivée.
  const [requested, setRequested] = useState(false);
  // Lu une seule fois : si l'effet se relance avant la fin du délai, le lien n'est pas perdu.
  const deepLinkRef = useRef<JournalSource | null | undefined>(undefined);
  const setPhase = useSetNightJournalPhase();
  const validatedDialogOpen = useIsValidatedDialogOpen();
  const onboardingOpen = useIsOnboardingGuideOpen();
  const tourOpen = useIsGuidedTourOpen();
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });

  useEffect(() => {
    if (!enabled || isDisabled()) {
      setPhase("none");
      return;
    }
    let cancelled = false;
    if (deepLinkRef.current === undefined) deepLinkRef.current = takeDeepLink();
    const timer = window.setTimeout(async () => {
      let result: NightJournalPayload | null = null;
      try {
        result = await sourceRef.current.load();
      } catch {
        result = null;
      }
      if (cancelled) return;
      // Bouton « Revoir le Journal » de l'Actualité : même édition, sans nouvel appel.
      const loaded = result;
      setJournalReopener(
        loaded
          ? () => {
              openedFromRef.current = "history";
              setRequested(true);
              setPending(loaded);
            }
          : null,
      );
      if (result && deepLinkRef.current) {
        openedFromRef.current = deepLinkRef.current;
        deepLinkRef.current = null;
        setRequested(true);
        setPending(result);
      } else if (result && result.view.autoShow && !seenThisSession(result)) setPending(result);
      else setPhase("none");
    }, INITIAL_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setJournalReopener(null);
    };
  }, [enabled, setPhase]);

  // Les dialogues qui passent avant (pari validé, guide, visite) le gardent « en attente ».
  const visible = pending !== null && !validatedDialogOpen && (requested || (!onboardingOpen && !tourOpen));
  useEffect(() => {
    if (visible) setPhase("showing");
  }, [visible, setPhase]);

  const finish = useCallback(() => {
    if (pending) {
      try {
        window.sessionStorage.setItem(seenKey(pending), "1");
      } catch {
        // Stockage indisponible : au pire il revient, sans gravité.
      }
      void sourceRef.current.markSeen?.(pending.view, openedFromRef.current ?? "auto")?.catch(() => {});
      openedFromRef.current = null;
    }
    setPending(null);
    setRequested(false);
    setPhase("closed");
  }, [pending, setPhase]);

  if (!pending || !visible) return null;
  return <NightJournalPopup view={pending.view} names={pending.names} onClose={finish} />;
}

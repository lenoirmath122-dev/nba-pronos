"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { useIsValidatedDialogOpen } from "@/components/ui/ValidatedDialog";
import {
  useIsAnnouncementPopupOpen,
  useIsGuidedTourOpen,
  useIsNbaCupPopupOpen,
  useIsNightJournalBusy,
  useIsOnboardingGuideOpen,
  useIsXmasCupPopupOpen,
  useSetAdminPopupOpen,
} from "@/components/weeklyPopup/WeeklyPopupProvider";
import { getMyAdminPopup } from "@/lib/actions/my-admin-popup";
import { ADMIN_POPUP_DISABLED_KEY, adminPopupSeenKey, type MyAdminPopup } from "@/lib/adminPopup";
import styles from "./AdminPopup.module.css";

// Annonce libre rédigée dans l'admin (CHANTIER_POPUP_ANNONCE_ADMIN). Même cycle
// que WeeklyPopupWatcher : lecture 800 ms après le montage puis au retour au
// premier plan. Ordre : « Pari validé », guide d'arrivée, Journal, NBA/Xmas
// Cup, annonce de compétition, ANNONCE, popup hebdo, récap, badges. « Vu » par appareil (localStorage).

const INITIAL_DELAY_MS = 800;
const RECHECK_INTERVAL_MS = 5 * 60 * 1000;

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rememberSeen(id: string) {
  try {
    window.localStorage.setItem(adminPopupSeenKey(id), "1");
  } catch {
    // Stockage indisponible : au pire elle revient à la prochaine ouverture.
  }
}

export function AdminPopupWatcher() {
  const [pending, setPending] = useState<MyAdminPopup | null>(null);
  const validatedDialogOpen = useIsValidatedDialogOpen();
  const onboardingOpen = useIsOnboardingGuideOpen();
  const tourOpen = useIsGuidedTourOpen();
  const journalBusy = useIsNightJournalBusy();
  const nbaCupOpen = useIsNbaCupPopupOpen();
  const xmasCupOpen = useIsXmasCupPopupOpen();
  const announcementOpen = useIsAnnouncementPopupOpen();
  const setProviderOpen = useSetAdminPopupOpen();
  const openRef = useRef(false);
  const lastCheckRef = useRef(0);
  const inFlightRef = useRef(false);
  // Garde en mémoire : sans stockage, pas de second affichage dans la page.
  const closedRef = useRef<string | null>(null);

  // Chaque sortie sans affichage DOIT libérer la file, sinon la popup hebdo, le
  // récap et les badges ne s'affichent plus.
  const check = useCallback(async () => {
    if (openRef.current || inFlightRef.current) return;
    if (readLocal(ADMIN_POPUP_DISABLED_KEY) === "1") {
      setProviderOpen(false);
      return;
    }
    inFlightRef.current = true;
    lastCheckRef.current = Date.now();
    try {
      let result: MyAdminPopup | null = null;
      try {
        result = await getMyAdminPopup();
      } catch {
        result = null;
      }
      if (result && closedRef.current !== result.id && readLocal(adminPopupSeenKey(result.id)) !== "1") {
        openRef.current = true;
        setPending(result);
        setProviderOpen(true);
        return;
      }
      setProviderOpen(false);
    } finally {
      inFlightRef.current = false;
    }
  }, [setProviderOpen]);

  useEffect(() => {
    const initial = window.setTimeout(() => void check(), INITIAL_DELAY_MS);
    function handleVisibility() {
      if (document.visibilityState === "visible" && Date.now() - lastCheckRef.current > RECHECK_INTERVAL_MS) {
        void check();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearTimeout(initial);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [check]);

  // Toute sortie (bouton, × Fermer, fond, Échap) marque comme vue.
  const finish = useCallback(() => {
    if (pending) {
      closedRef.current = pending.id;
      rememberSeen(pending.id);
    }
    openRef.current = false;
    setPending(null);
    setProviderOpen(false);
  }, [pending, setProviderOpen]);

  if (
    !pending || validatedDialogOpen || onboardingOpen || tourOpen || journalBusy || nbaCupOpen || xmasCupOpen ||
    announcementOpen
  ) {
    return null;
  }

  return (
    <ModalDialog title={pending.title} onClose={finish}>
      <div className={styles.content}>
        <p className={styles.body}>{pending.body}</p>
        {pending.url ? (
          <Link href={pending.url} className={styles.button} onClick={finish}>
            Voir
          </Link>
        ) : (
          <button type="button" className={styles.button} onClick={finish}>
            OK
          </button>
        )}
      </div>
    </ModalDialog>
  );
}

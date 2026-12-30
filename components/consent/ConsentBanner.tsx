"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CONSENT_OPEN_EVENT, writeConsent } from "@/lib/consent/consent";
import styles from "./ConsentBanner.module.css";

// Bandeau de consentement (CNIL) : « Accepter » et « Refuser » au même niveau.
// Ouvert seulement par « Gérer les cookies » (ConsentSettingsLink), jamais tout
// seul (30/12/2026) : sans accord aucun traceur n'est chargé, et la question
// est posée aux seuls visiteurs venus d'une publicité, sur l'écran d'accueil
// (components/tour/GuestWelcome.tsx).
export function ConsentBanner() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const reopen = () => setOpen(true);
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  if (!open) return null;

  const choose = (choice: "granted" | "denied") => {
    setOpen(false);
    writeConsent(choice);
  };

  return (
    <div className={styles.banner} data-consent-banner="" role="dialog" aria-live="polite" aria-label="Choix des cookies">
      <p className={styles.text}>
        Avec ton accord, nous utilisons le pixel Meta pour mesurer l&apos;efficacité de nos publicités sur
        Instagram et Facebook. Sans accord, rien n&apos;est envoyé à Meta et le site marche pareil.{" "}
        <Link href="/confidentialite#cookies" prefetch={false} className={styles.link}>
          En savoir plus
        </Link>
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={() => choose("denied")}>
          Refuser
        </button>
        <button type="button" className={styles.button} onClick={() => choose("granted")}>
          Accepter
        </button>
      </div>
    </div>
  );
}

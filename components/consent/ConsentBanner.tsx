"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CONSENT_OPEN_EVENT, readConsent, subscribeConsent, writeConsent } from "@/lib/consent/consent";
import styles from "./ConsentBanner.module.css";

// Bandeau de consentement (CNIL) : « Accepter » et « Refuser » au même niveau,
// aucun traceur avant un choix. Réaffiché après 6 mois ou via « Gérer les
// cookies » (ConsentSettingsLink).
export function ConsentBanner() {
  const consent = useSyncExternalStore(subscribeConsent, readConsent, () => "pending" as const);
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    const reopen = () => setReopened(true);
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  // Côté serveur ("pending") : rien, pour ne pas flasher chez qui a déjà choisi.
  if (consent === "pending" || (consent !== null && !reopened)) return null;

  const choose = (choice: "granted" | "denied") => {
    setReopened(false);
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

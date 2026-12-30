"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { isAdVisitor } from "@/lib/consent/adVisitor";
import { readConsent, writeConsent } from "@/lib/consent/consent";
import { markTourShownThisVisit } from "@/lib/tour/state";
import styles from "./GuestWelcome.module.css";

// Accueil d'un visiteur sans compte (30/12/2026) : « étape 0 » de la visite
// guidée, qui ne démarre plus toute seule pour lui. Monté par GuidedTour, donc
// jamais au rendu serveur (lecture du navigateur sans risque d'hydratation).
//
// Cookies Meta : la question n'est posée qu'à un visiteur venu d'une publicité
// et qui n'a pas encore choisi. Case jamais précochée (RGPD : une case cochée
// d'office ne vaut pas accord) ; continuer sans la cocher vaut refus.

type GuestWelcomeProps = {
  onDiscover: () => void;
  onSkip: () => void;
};

export function GuestWelcome({ onDiscover, onSkip }: GuestWelcomeProps) {
  const titleId = useId();
  const bodyId = useId();
  const [askConsent] = useState(() => readConsent() === null && isAdVisitor());
  const [accepted, setAccepted] = useState(false);

  // Les popups d'annonce attendent la visite suivante, comme après le guide.
  useEffect(() => markTourShownThisVisit(), []);

  function leave(next: () => void) {
    if (askConsent) writeConsent(accepted ? "granted" : "denied");
    next();
  }

  return (
    <div className={styles.backdrop}>
      <FocusTrap
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-tour-ui=""
        onClose={() => leave(onSkip)}
      >
        <h2 id={titleId} className={styles.title}>
          Bienvenue sur Panier Ballon
        </h2>
        <p id={bodyId} className={styles.body}>
          Merci d&apos;être là ! Ici, tu pronostiques les matchs NBA chaque soir : le vainqueur, l&apos;écart, et tu
          te mesures à tes amis.
        </p>

        {askConsent ? (
          <div className={styles.consent}>
            <label className={styles.consentLabel}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
              />
              <span>J&apos;aide Panier Ballon à mesurer ses pubs (cookies Meta, facultatif).</span>
            </label>
            <Link href="/confidentialite#cookies" prefetch={false} className={styles.link}>
              En savoir plus
            </Link>
          </div>
        ) : null}

        <button type="button" className={styles.primary} onClick={() => leave(onDiscover)}>
          Découvrir le jeu
        </button>
        <button type="button" className={styles.secondary} onClick={() => leave(onSkip)}>
          Voir les matchs
        </button>
        <p className={styles.footer}>
          Déjà un compte ?{" "}
          <Link href="/login" prefetch={false} className={styles.link} onClick={() => leave(onSkip)}>
            Se connecter
          </Link>
        </p>
      </FocusTrap>
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { FocusTrap } from "./FocusTrap";
import { Backdrop } from "./Backdrop";
import styles from "./ModalDialog.module.css";

// Fenêtre centrée générique (17/08/2026, extraite de
// components/bets/BetFormModal.tsx pour être réutilisée par
// InlineBetForm.tsx en mode "modal" — même coquille visuelle, seul le sens
// de `onClose` diffère : BetFormModal ferme via `router.back()` (le
// formulaire est une VRAIE page), InlineBetForm via un simple `setIsOpen
// (false)` (le formulaire est une pop-up sur une carte, pas une navigation).
// Portalée vers document.body : échappe à tout contexte d'empilement
// ancestral (ex. .photo-page), même raison que les autres dialogues du
// projet (DeleteMatchButton, ResetBracketButton...).

type ModalDialogProps = {
  title: string;
  /** Titre lu par les lecteurs d'écran mais masqué à l'écran (le contenu porte déjà le titre). */
  hideTitle?: boolean;
  onClose: () => void;
  children: React.ReactNode;
};

export function ModalDialog({ title, hideTitle, onClose, children }: ModalDialogProps) {
  // La page derrière ne défile plus tant que la popup est ouverte (sinon le
  // geste de scroll « traverse » la popup, surtout sur mobile).
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return createPortal(
    <Backdrop className={styles.backdrop} onClose={onClose}>
      <FocusTrap
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-dialog-title"
        onClose={onClose}
      >
        <div className={`${styles.header} ${hideTitle ? styles.headerCompact : ""}`}>
          <p id="modal-dialog-title" className={hideTitle ? styles.titleHidden : styles.title}>
            {title}
          </p>
          <button type="button" className={styles.close} onClick={onClose}>
            × Fermer
          </button>
        </div>
        {children}
      </FocusTrap>
    </Backdrop>,
    document.body
  );
}

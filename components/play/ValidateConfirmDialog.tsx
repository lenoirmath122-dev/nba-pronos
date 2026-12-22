"use client";

import { createPortal } from "react-dom";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { Backdrop } from "@/components/ui/Backdrop";
import { Spinner } from "@/components/ui/Spinner";
import styles from "./UpcomingRow.module.css";

// Dialogue de VALIDATION d'un prono, extrait d'UpcomingRow le 22/10/2026 pour
// être partagé avec la carte « Prochain prono » de l'Accueil. Distinct du
// dialogue C2 de perte de saisie : wording et déclencheur différents, ne pas
// fusionner. Portalé vers document.body (20/09/2026) : la carte porte
// .glass-card, dont le backdrop-filter (thème Photo) crée un contexte
// d'empilement qui piégeait le backdrop position:fixed à l'intérieur de la
// carte — même raison/fix que ModalDialog. Styles : ceux d'UpcomingRow (une
// seule source pour l'apparence des boutons du dialogue).

export function PendingLabel({ label }: { label: string }) {
  return (
    <span className={styles.pendingLabel}>
      <Spinner size="sm" />
      {label}
    </span>
  );
}

type ValidateConfirmDialogProps = {
  matchId: string;
  /** Le prono en toutes lettres (« CLE bat PHI de 5 pts ? »). */
  title: string;
  isUnsaved: boolean;
  isPending: boolean;
  pendingAction: "draft" | "validate" | null;
  onClose: () => void;
  onValidate: () => void;
  onValidateDefinitively: () => void;
};

export function ValidateConfirmDialog({
  matchId,
  title,
  isUnsaved,
  isPending,
  pendingAction,
  onClose,
  onValidate,
  onValidateDefinitively,
}: ValidateConfirmDialogProps) {
  return createPortal(
    <Backdrop className={styles.backdrop} onClose={onClose}>
      <FocusTrap
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`validate-title-${matchId}`}
        onClose={onClose}
      >
        <p id={`validate-title-${matchId}`} className={styles.dialogTitle}>
          {title}
        </p>
        <p className={styles.dialogBody}>
          Une fois validé, ton prono ne change plus. Tu verras alors ceux des autres.
        </p>
        <div className={styles.dialogActions}>
          {/* Saisie pas encore enregistrée : on l'enregistre puis on la valide. */}
          <button
            type="button"
            className={styles.dialogConfirm}
            onClick={isUnsaved ? onValidateDefinitively : onValidate}
            disabled={isPending}
          >
            {isPending && pendingAction === "validate" ? <PendingLabel label="Validation…" /> : "Oui, je valide"}
          </button>
          <button type="button" className={styles.dialogCancel} onClick={onClose} disabled={isPending}>
            Revenir
          </button>
        </div>
      </FocusTrap>
    </Backdrop>,
    document.body
  );
}

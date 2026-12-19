"use client";

import { requestJournalReopen, useCanReopenJournal } from "./reopenStore";
import styles from "./ReopenJournalButton.module.css";

/** Onglet Actualité : rouvre la popup du Journal de la nuit (rien si aucune édition). */
export function ReopenJournalButton() {
  const canReopen = useCanReopenJournal();
  if (!canReopen) return null;
  return (
    <button type="button" className={styles.button} onClick={requestJournalReopen}>
      Revoir le Journal de la nuit
    </button>
  );
}

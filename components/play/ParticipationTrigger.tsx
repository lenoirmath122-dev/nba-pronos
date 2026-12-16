"use client";

import { useState } from "react";
import type { OtherPrediction } from "@/lib/queries/play";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { PeopleIcon } from "@/components/icons/play-icons";
import { RevealPanelUpcoming } from "./RevealPanelUpcoming";
import styles from "./ParticipationTrigger.module.css";

// Déclencheur compact du bandeau participation (14/09/2026, remplace
// l'ancien bandeau texte toujours visible en bas de carte) : icône sociale et
// texte court sur deux lignes (audit UX du 16/12/2026), dans une colonne
// étroite à droite des équipes — le détail ne s'affiche qu'en popup.
type ParticipationTriggerProps = {
  isRevealed: boolean;
  predictedCount: number;
  eligibleCount: number;
  others: OtherPrediction[];
  absentees: string[];
};

export function ParticipationTrigger({
  isRevealed,
  predictedCount,
  eligibleCount,
  others,
  absentees,
}: ParticipationTriggerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const label =
    predictedCount === 0 ? "Voir qui a joué" : `${predictedCount} ${predictedCount === 1 ? "a" : "ont"} joué`;

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => setIsOpen(true)} aria-label={label}>
        <PeopleIcon size={14} aria-hidden="true" />
        <span>{label}</span>
      </button>
      {isOpen && (
        <ModalDialog title="Participation" onClose={() => setIsOpen(false)}>
          <div className={styles.modalContent}>
            <RevealPanelUpcoming
              isRevealed={isRevealed}
              predictedCount={predictedCount}
              eligibleCount={eligibleCount}
              others={others}
              absentees={absentees}
            />
          </div>
        </ModalDialog>
      )}
    </>
  );
}

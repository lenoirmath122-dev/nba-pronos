"use client";

import { useFormStatus } from "react-dom";
import { Spinner } from "@/components/ui/Spinner";
import styles from "./ValidationBetCard.module.css";

// Bouton « Relancer l'IA » (14/12/2026) : seul morceau client de la carte,
// pour afficher l'attente pendant l'appel IA (~5 à 15 s).
export function RestructureBetButton() {
  const { pending } = useFormStatus();

  return (
    <>
      <button type="submit" className={styles.restructureButton} disabled={pending} aria-busy={pending}>
        {pending ? (
          <>
            <Spinner size="sm" />
            Analyse en cours…
          </>
        ) : (
          "Relancer l'IA"
        )}
      </button>
      <p className={styles.pendingHint} aria-live="polite">
        {pending ? "L'IA analyse le pari, ça peut prendre une quinzaine de secondes." : ""}
      </p>
    </>
  );
}

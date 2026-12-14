"use client";

import { useState, useTransition } from "react";
import { computeXmasComboAction } from "@/lib/actions/admin";
import styles from "./RecalculateButton.module.css";

// Christmas Cup : (re)calcule le Combo de Noël. Normalement automatique quand
// le dernier match du 25/12 est scoré ; ce bouton sert de secours et à
// relancer après une correction de score. Idempotent.

export function XmasComboButton() {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    if (!window.confirm("Calculer (ou recalculer) le combo de Noël ? Opération sans risque, rejouable.")) return;
    setMessage(null);
    startTransition(async () => {
      const result = await computeXmasComboAction();
      setMessage(result.success ? { ok: true, text: result.message } : { ok: false, text: result.error });
    });
  }

  return (
    <div className={styles.wrapper}>
      <button type="button" className={styles.recalculateButton} disabled={isPending} onClick={handleClick}>
        {isPending ? "Calcul…" : "Calculer le combo de Noël"}
      </button>
      {message && (
        <p className={message.ok ? undefined : styles.error} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
    </div>
  );
}

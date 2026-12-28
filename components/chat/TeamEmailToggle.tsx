"use client";

import { useState, useTransition } from "react";
import { updateEmailPreference } from "@/lib/actions/notifications";
import styles from "./TeamEmailToggle.module.css";

// Case du fil « Équipe Panier Ballon ». Elle pilote la préférence existante
// `email_chat_enabled`, la même que « Messages du chat » dans les réglages.

export function TeamEmailToggle({ initialEnabled }: { initialEnabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle(next: boolean) {
    setEnabled(next);
    setError(null);
    startTransition(async () => {
      try {
        const result = await updateEmailPreference("chat", next);
        if (result.success) return;
        setError(result.error);
      } catch {
        setError("Réglage non enregistré, réessaie.");
      }
      setEnabled(!next);
    });
  }

  return (
    <div className={`${styles.box} glass-card`}>
      <label className={styles.label}>
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={enabled}
          disabled={pending}
          onChange={(e) => toggle(e.target.checked)}
          aria-describedby="team-email-hint"
        />
        Me prévenir par e-mail quand l&apos;équipe répond
      </label>
      <p id="team-email-hint" className={styles.hint}>
        Ce réglage vaut pour tous les e-mails du chat (« Messages du chat » dans les notifications). Si les notifications
        push sont actives, tu reçois un push à la place. Au plus un e-mail par 24 h.
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

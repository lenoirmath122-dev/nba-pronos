"use client";

import { useState, useTransition } from "react";
import { sendTestBroadcast } from "@/lib/actions/admin-notifications";
import styles from "./Today.module.css";

// « M'envoyer une notif de test » : réutilise l'envoi test des notifications
// admin, qui ne vise que l'admin connecté (la cible passée est ignorée).

export function TestNotificationButton() {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<string | null>(null);

  const send = () =>
    startTransition(async () => {
      setResult(null);
      const response = await sendTestBroadcast({
        kind: "important",
        title: "Notif de test",
        body: "Si tu lis ceci, tes notifications admin arrivent bien.",
        emailBody: "",
        url: "/admin",
        target: { type: "users", ids: [] },
        channels: "auto",
        scheduledLocal: "",
      });
      setResult(response.success ? response.message : response.error);
    });

  return (
    <div className={styles.test}>
      <button type="button" className={styles.secondaryButton} onClick={send} disabled={pending} aria-busy={pending}>
        {pending ? "Envoi…" : "M'envoyer une notif de test"}
      </button>
      <p className={styles.meta} role="status">
        {result}
      </p>
    </div>
  );
}

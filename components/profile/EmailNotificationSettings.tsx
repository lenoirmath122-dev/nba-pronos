"use client";

import { useState } from "react";
import { updateEmailPreference } from "@/lib/actions/notifications";
import type { EmailCategory } from "@/lib/email/preferences";
import styles from "./EmailNotificationSettings.module.css";

// Section « Notifications par email » du Profil. Quatre interrupteurs accessibles
// (role="switch", clavier natif : ce sont des <button>), annonce « Enregistré »
// dans une zone role="status". Les e-mails de jeu sont activés par défaut ; quand
// le push est actif, il les remplace (aucun doublon), ce que la section indique.

type Values = Record<EmailCategory, boolean>;

const ITEMS: { category: EmailCategory; label: string; hint: string; coveredByPush: boolean }[] = [
  {
    category: "reminders",
    label: "Rappels de pronos",
    hint: "Un rappel le soir, avant la fermeture des pronos, si tu n'as pas encore joué.",
    coveredByPush: true,
  },
  {
    category: "results",
    label: "Résultats et classement",
    hint: "Tes points et ta place au classement, le matin après les matchs.",
    coveredByPush: true,
  },
  {
    category: "chat",
    label: "Messages du chat",
    hint: "Un récap par heure au plus, jamais la nuit, et les réponses de l'équipe (au plus un e-mail par 24 h).",
    coveredByPush: true,
  },
  {
    category: "news",
    label: "Nouvelles compétitions",
    hint: "Les annonces de nouvelles compétitions. Désactivé tant que tu ne l'as pas demandé.",
    coveredByPush: false,
  },
];

export function EmailNotificationSettings({ initial, pushActive }: { initial: Values; pushActive: boolean }) {
  const [values, setValues] = useState<Values>(initial);
  const [busy, setBusy] = useState<EmailCategory | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function toggle(category: EmailCategory) {
    if (busy) return;
    const next = !values[category];
    setBusy(category);
    setError(null);
    setStatus("");
    setValues((current) => ({ ...current, [category]: next }));
    try {
      const result = await updateEmailPreference(category, next);
      if (result.success) {
        setStatus("Enregistré");
      } else {
        setValues((current) => ({ ...current, [category]: !next }));
        setError(result.error);
      }
    } catch (err) {
      setValues((current) => ({ ...current, [category]: !next }));
      setError(err instanceof Error ? err.message : "Erreur inattendue, réessaie.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={styles.group}>
      <p className={styles.intro}>
        Tu reçois ces emails tant que tu n&apos;as pas activé les notifications push.
        {pushActive
          ? " Push actif : les emails de rappels, de résultats et de chat sont remplacés par le push."
          : " Pour passer au push : installe l'app (iPhone : Partager puis « Sur l'écran d'accueil » ; Android : menu ⋮ puis « Installer l'application »), ouvre-la, puis choisis « Notifications push » ci-dessus."}
      </p>
      <ul className={styles.list}>
        {ITEMS.map((item) => {
          const labelId = `email-pref-${item.category}-label`;
          const hintId = `email-pref-${item.category}-hint`;
          const on = values[item.category];
          return (
            <li key={item.category} className={styles.row}>
              <div className={styles.text}>
                <span id={labelId} className={styles.label}>
                  {item.label}
                </span>
                <span id={hintId} className={styles.hint}>
                  {item.hint}
                  {pushActive && item.coveredByPush ? " Push actif : remplacé par le push." : ""}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-labelledby={labelId}
                aria-describedby={hintId}
                disabled={busy !== null}
                className={`${styles.switch} ${on ? styles.switchOn : ""}`}
                onClick={() => void toggle(item.category)}
              >
                <span className={styles.thumb} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <p role="status" className={styles.saved}>
        {status}
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { updateEmailPreference } from "@/lib/actions/notifications";
import type { EmailCategory } from "@/lib/email/preferences";
import styles from "./EmailNotificationSettings.module.css";

// Bloc « Par e-mail » des notifications. Quatre interrupteurs accessibles
// (role="switch", clavier natif : ce sont des <button>), « Enregistré » à côté de
// la ligne touchée. Seule la ligne en cours d'enregistrement ignore les appuis
// (aria-disabled, pour ne pas perdre le focus). Les e-mails de jeu sont activés
// par défaut ; les notifications sur le téléphone les remplacent (aucun doublon).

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
  // Par ligne : "saving" pendant l'envoi, "saved" après. Le verrou est une ref :
  // deux appuis dans le même rendu ne doivent partir qu'une fois.
  const [rows, setRows] = useState<Partial<Record<EmailCategory, "saving" | "saved">>>({});
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(new Set<EmailCategory>());

  async function toggle(category: EmailCategory) {
    if (locked.current.has(category)) return;
    locked.current.add(category);
    const next = !values[category];
    setError(null);
    setRows((current) => ({ ...current, [category]: "saving" }));
    setValues((current) => ({ ...current, [category]: next }));
    let failure: string | null = null;
    try {
      const result = await updateEmailPreference(category, next);
      if (!result.success) failure = result.error;
    } catch (err) {
      failure = err instanceof Error ? err.message : "Erreur inattendue, réessaie.";
    }
    locked.current.delete(category);
    if (failure !== null) {
      setValues((current) => ({ ...current, [category]: !next }));
      setError(failure);
    }
    setRows((current) => ({ ...current, [category]: failure === null ? "saved" : undefined }));
  }

  return (
    <div className={styles.group}>
      <p className={styles.intro}>
        {pushActive
          ? "Les notifications sur ton téléphone sont activées : elles remplacent les e-mails de rappels, de résultats et de chat. Tu n’es pas prévenu deux fois."
          : "Si tu actives aussi les notifications sur ton téléphone, elles remplaceront les e-mails de rappels, de résultats et de chat : tu ne seras pas prévenu deux fois. Pour les activer, installe l’app (iPhone : Partager puis « Sur l’écran d’accueil » ; Android : menu ⋮ puis « Installer l’application »), puis ouvre-la."}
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
                  {pushActive && item.coveredByPush ? " Remplacé par la notification sur ton téléphone." : ""}
                </span>
              </div>
              <div className={styles.control}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-labelledby={labelId}
                  aria-describedby={hintId}
                  aria-disabled={rows[item.category] === "saving"}
                  className={`${styles.switch} ${on ? styles.switchOn : ""}`}
                  onClick={() => void toggle(item.category)}
                >
                  <span className={styles.thumb} aria-hidden="true" />
                </button>
                <span className={styles.state} aria-hidden="true">
                  {on ? "Activé" : "Coupé"}
                </span>
                <span role="status" className={styles.saved}>
                  {rows[item.category] === "saving" ? "Enregistrement…" : rows[item.category] === "saved" ? "Enregistré" : ""}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { saveNightJournalSettings } from "@/lib/actions/admin-night-journal";
import { THEME_KEYS, type ThemeKey } from "@/lib/nightJournal/content";
import styles from "./NightJournalAdmin.module.css";

const THEME_LABEL: Record<ThemeKey, string> = { default: "Par défaut", christmas: "Christmas", nba_cup: "NBA Cup", playoffs: "Playoffs" };

type Props = { enabled: boolean; themeKey: ThemeKey; autoPublish: boolean };

/** Interrupteur, thème et publication automatique de la compétition active. */
export function JournalSettingsForm(props: Props) {
  const [enabled, setEnabled] = useState(props.enabled);
  const [themeKey, setThemeKey] = useState<ThemeKey>(props.themeKey);
  const [autoPublish, setAutoPublish] = useState(props.autoPublish);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const save = () => {
    if (enabled && !props.enabled && !window.confirm("Allumer le Journal : la génération nocturne se déclenche dès le prochain passage du cron. Continuer ?")) return;
    setFeedback(null);
    start(async () => {
      const r = await saveNightJournalSettings({ enabled, themeKey, autoPublish });
      setFeedback(r.success ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });
  };

  return (
    <div className={styles.stack}>
      <label className={styles.check}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Journal de la nuit activé sur la compétition
      </label>
      <p className={styles.hint}>Génère une édition chaque matin. Les joueurs ne la voient qu&apos;une fois publiée, et seulement si NIGHT_JOURNAL_ENABLED=1 est posé côté serveur.</p>
      <label className={styles.field}>
        <span className={styles.label}>Thème éditorial</span>
        <select className={styles.select} value={themeKey} onChange={(e) => setThemeKey(e.target.value as ThemeKey)}>
          {THEME_KEYS.map((k) => (
            <option key={k} value={k}>{THEME_LABEL[k]}</option>
          ))}
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={autoPublish} onChange={(e) => setAutoPublish(e.target.checked)} />
        Publier automatiquement une édition sans avertissement bloquant
      </label>
      <p className={styles.hint}>Désactivé : chaque édition reste en brouillon jusqu&apos;à ta relecture.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={pending} onClick={save}>
          {pending ? "Enregistrement…" : "Enregistrer les réglages"}
        </button>
      </div>
      {feedback ? <p className={feedback.ok ? styles.ok : styles.err} role="status">{feedback.text}</p> : null}
    </div>
  );
}

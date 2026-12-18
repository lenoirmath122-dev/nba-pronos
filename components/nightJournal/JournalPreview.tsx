"use client";

import { useMemo, useState } from "react";
import { THEME_KEYS, type ThemeKey } from "@/lib/nightJournal/content";
import { SAMPLE_NIGHTS, sampleInput, sampleNightJournalView, sampleProfiles } from "@/lib/nightJournal/sampleView";
import { NightJournalPopup } from "./NightJournalPopup";
import styles from "./JournalPreview.module.css";

// Aperçu admin du Journal (Lot 2, base des aperçus du Lot 3) : les nuits
// d'exemple, un profil par scénario, thème éditorial forçable. Mêmes composants
// que la popup des joueurs.

const THEME_LABEL: Record<ThemeKey, string> = {
  default: "Par défaut",
  christmas: "Christmas",
  nba_cup: "NBA Cup",
  playoffs: "Playoffs",
};

const NIGHT_LABEL: Record<string, string> = {
  "christmas-2026-12-18": "Christmas Cup · 18/12/2026",
  "nba_cup-2026-12-09": "NBA Cup · 09/12/2026",
  "default-2026-11-28": "Saison · 28/11/2026",
};

const SCENARIO_LABEL: Record<string, string> = {
  aucun_prono: "Aucun prono",
  bonus_seul: "Bonus seul",
  zero_point: "Zéro point",
  sauve_par_le_bonus: "Sauvé par le bonus",
  ecart_exact: "Écart exact",
  sans_faute: "Sans faute",
  bon_vainqueur: "Bon vainqueur",
  nuit_mitigee: "Nuit mitigée",
};

export function JournalPreview() {
  const [night, setNight] = useState<string>(SAMPLE_NIGHTS[0]);
  const [profile, setProfile] = useState<string>("");
  const [theme, setTheme] = useState<ThemeKey | "auto">("auto");
  const [open, setOpen] = useState(false);

  const profiles = useMemo(() => sampleProfiles(night), [night]);
  const userId = profile && profiles.some((p) => p.userId === profile) ? profile : (profiles[0]?.userId ?? "");
  const payload = useMemo(() => {
    const view = sampleNightJournalView(night, userId === "none" ? null : userId);
    const names = Object.fromEntries(sampleInput(night).players.map((p) => [p.id, p.label]));
    return { view, names };
  }, [night, userId]);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Aperçu du Journal de la nuit</h1>
      <p className={styles.note}>Nuits réelles anonymisées, textes de repli. Aucune lecture en base.</p>
      <div className={styles.controls}>
        <label>
          Nuit
          <select value={night} onChange={(e) => { setNight(e.target.value); setProfile(""); }}>
            {SAMPLE_NIGHTS.map((n) => (
              <option key={n} value={n}>{NIGHT_LABEL[n] ?? n}</option>
            ))}
          </select>
        </label>
        <label>
          Profil
          <select value={userId} onChange={(e) => setProfile(e.target.value)}>
            {profiles.map((p) => (
              <option key={p.userId} value={p.userId}>{SCENARIO_LABEL[p.scenario] ?? p.scenario}</option>
            ))}
            <option value="none">Sans édition personnelle</option>
          </select>
        </label>
        <label>
          Thème
          <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeKey | "auto")}>
            <option value="auto">Celui de l&apos;édition ({THEME_LABEL[payload.view.content.themeKey]})</option>
            {THEME_KEYS.map((k) => (
              <option key={k} value={k}>{THEME_LABEL[k]}</option>
            ))}
          </select>
        </label>
        <button type="button" className={styles.open} onClick={() => setOpen(true)}>
          Ouvrir le Journal
        </button>
      </div>
      {open ? (
        <NightJournalPopup
          key={`${night}-${userId}-${theme}`}
          view={payload.view}
          names={payload.names}
          themeOverride={theme === "auto" ? undefined : theme}
          onClose={() => setOpen(false)}
          onPrimaryAction={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

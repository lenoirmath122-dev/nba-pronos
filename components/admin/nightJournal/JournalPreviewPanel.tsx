"use client";

import { useState } from "react";
import { THEME_KEYS, type NightJournalView, type PersonalEdition, type ThemeKey } from "@/lib/nightJournal/content";
import { NightJournalPopup } from "@/components/nightJournal/NightJournalPopup";
import styles from "./NightJournalAdmin.module.css";

const THEME_LABEL: Record<ThemeKey, string> = { default: "Par défaut", christmas: "Christmas", nba_cup: "NBA Cup", playoffs: "Playoffs" };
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

export type PreviewProfile = { key: string; scenario: string; pseudo: string; me: PersonalEdition };

type Props = { view: NightJournalView; names: Record<string, string>; profiles: PreviewProfile[] };

/** Aperçu avec les composants de la popup joueur : un profil par scénario, les deux onglets, thème forçable. */
export function JournalPreviewPanel({ view, names, profiles }: Props) {
  const [profile, setProfile] = useState(profiles[0]?.key ?? "none");
  const [theme, setTheme] = useState<ThemeKey | "auto">("auto");
  const [open, setOpen] = useState(false);
  const chosen = profiles.find((p) => p.key === profile);
  const shown: NightJournalView = { ...view, me: chosen?.me ?? null };

  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>Profil du joueur</span>
          <select className={styles.select} value={profile} onChange={(e) => setProfile(e.target.value)}>
            {profiles.map((p) => (
              <option key={p.key} value={p.key}>{SCENARIO_LABEL[p.scenario] ?? p.scenario} ({p.pseudo})</option>
            ))}
            <option value="none">Sans édition personnelle</option>
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Thème</span>
          <select className={styles.select} value={theme} onChange={(e) => setTheme(e.target.value as ThemeKey | "auto")}>
            <option value="auto">Celui de l&apos;édition ({THEME_LABEL[view.content.themeKey]})</option>
            {THEME_KEYS.map((k) => (
              <option key={k} value={k}>{THEME_LABEL[k]}</option>
            ))}
          </select>
        </label>
        <button type="button" className={styles.secondary} onClick={() => setOpen(true)}>
          Ouvrir l&apos;aperçu
        </button>
      </div>
      <p className={styles.hint}>Rendu exact de la popup joueur (onglets « Ma nuit » et « La nuit de la ligue »), sur les textes enregistrés. Enregistre une retouche avant de la prévisualiser.</p>
      {open ? (
        <NightJournalPopup
          key={`${profile}-${theme}-${view.version}`}
          view={shown}
          names={names}
          themeOverride={theme === "auto" ? undefined : theme}
          onClose={() => setOpen(false)}
          onPrimaryAction={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

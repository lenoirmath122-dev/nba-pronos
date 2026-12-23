"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { updateBackgroundTheme, updateThemePreference } from "@/lib/actions/profile";
import { themeAttributes, type BackgroundTheme, type ThemePreference } from "@/lib/theme/cookie";
import styles from "./profileShared.module.css";

// Options du sélecteur « Thème » (06/08/2026) — Sombre/Clair/Photo, 3 choix
// mutuellement exclusifs depuis la fusion avec l'ancien fond d'écran
// indépendant (migrations 20260806100000/20260806110000).
const THEMES: { value: ThemePreference; label: string }[] = [
  { value: "DARK", label: "Sombre" },
  { value: "LIGHT", label: "Clair" },
  { value: "PHOTO", label: "Photo" },
];

// Options du sous-sélecteur de photo, affiché seulement si le thème Photo
// est actif — miroir de background_theme (enum Postgres, migration
// 20260806090000). Étendre plus tard = 1 nouvel item ici + 1 valeur d'enum +
// 1 override [data-bg="..."] dans app/tokens.css + les 2 assets
// (hero-<x>.jpg, hero-<x>-thumb.jpg).
const BACKGROUND_THEMES: { value: BackgroundTheme; label: string; thumb: string }[] = [
  { value: "MURAL", label: "Fresque streetball", thumb: "/brand/hero-mural-thumb.jpg" },
  { value: "HOOP", label: "Panier vu du dessus", thumb: "/brand/hero-hoop-thumb.jpg" },
  { value: "HK", label: "Terrain à Hong Kong", thumb: "/brand/hero-hk-thumb.jpg" },
];

type Appearance = { theme: ThemePreference; background: BackgroundTheme };

function applyToPage({ theme, background }: Appearance) {
  const root = document.documentElement;
  const attrs = themeAttributes(theme, background);
  if (attrs.theme) root.setAttribute("data-theme", attrs.theme);
  else root.removeAttribute("data-theme");
  if (attrs.bg) root.setAttribute("data-bg", attrs.bg);
  else root.removeAttribute("data-bg");
}

export function ThemeSection({ theme, backgroundTheme }: { theme: ThemePreference; backgroundTheme: BackgroundTheme }) {
  const [current, setCurrent] = useState<Appearance>({ theme, background: backgroundTheme });
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  // L'écran change dès l'appui ; retour en arrière si l'enregistrement échoue.
  async function choose(next: Appearance, save: () => Promise<{ success: boolean; error?: string }>) {
    if (lock.current) return;
    lock.current = true;
    const previous = current;
    setCurrent(next);
    applyToPage(next);
    setStatus("Enregistrement…");
    setError(null);
    let failure: string | null = null;
    try {
      const result = await save();
      if (!result.success) failure = result.error ?? "Erreur inattendue, réessaie.";
    } catch {
      failure = "Enregistrement impossible, réessaie.";
    }
    if (failure) {
      setCurrent(previous);
      applyToPage(previous);
    }
    setError(failure);
    setStatus(failure ? "" : "Enregistré");
    lock.current = false;
  }

  return (
    <section className={`${styles.section} glass-card`}>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.themePicker}>
        {THEMES.map((t) => {
          const isActive = current.theme === t.value;
          return (
            <button
              key={t.value}
              type="button"
              className={isActive ? `${styles.themeOption} ${styles.themeOptionActive}` : styles.themeOption}
              aria-pressed={isActive}
              onClick={() => {
                if (!isActive) void choose({ ...current, theme: t.value }, () => updateThemePreference(t.value));
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {current.theme === "PHOTO" && (
        <div className={styles.bgPicker}>
          {BACKGROUND_THEMES.map((bg) => {
            const isActive = current.background === bg.value;
            return (
              <button
                key={bg.value}
                type="button"
                className={isActive ? `${styles.bgOption} ${styles.bgOptionActive}` : styles.bgOption}
                aria-pressed={isActive}
                onClick={() => {
                  if (!isActive) void choose({ ...current, background: bg.value }, () => updateBackgroundTheme(bg.value));
                }}
              >
                <Image src={bg.thumb} alt="" width={96} height={96} unoptimized className={styles.bgThumb} />
                <span className={styles.bgLabel}>{bg.label}</span>
              </button>
            );
          })}
        </div>
      )}
      <p role="status" className={styles.hint}>
        {status}
      </p>
    </section>
  );
}

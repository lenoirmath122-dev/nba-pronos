import { isThemeKey, type ThemeKey } from "../content";

// Journal de la nuit, Lot 3 : réglages de la compétition. On fusionne le jsonb
// `night_journal_settings` : seules les clés gérées ici sont écrites, les autres
// (ajoutées par le Lot 4) sont conservées telles quelles.

export type SettingsPatch = { enabled?: boolean; themeKey?: string; autoPublish?: boolean };

export type SettingsWrite =
  | { ok: true; columns: { night_journal?: boolean; theme_key?: ThemeKey; night_journal_settings?: Record<string, unknown> } }
  | { ok: false; error: string };

export function mergeSettings(raw: unknown, autoPublish: boolean): Record<string, unknown> {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return { ...base, autoPublish };
}

/** Colonnes à écrire (seulement celles qui changent). */
export function planSettings(current: { night_journal: boolean; theme_key: string; night_journal_settings: unknown }, patch: SettingsPatch): SettingsWrite {
  const columns: Extract<SettingsWrite, { ok: true }>["columns"] = {};
  if (patch.enabled !== undefined && patch.enabled !== current.night_journal) columns.night_journal = patch.enabled;
  if (patch.themeKey !== undefined && patch.themeKey !== current.theme_key) {
    if (!isThemeKey(patch.themeKey)) return { ok: false, error: "Thème inconnu." };
    columns.theme_key = patch.themeKey;
  }
  if (patch.autoPublish !== undefined) {
    const currentAuto = (current.night_journal_settings as { autoPublish?: unknown } | null)?.autoPublish === true;
    if (patch.autoPublish !== currentAuto) columns.night_journal_settings = mergeSettings(current.night_journal_settings, patch.autoPublish);
  }
  return { ok: true, columns };
}

// Réglages propres à une compétition (chantier « création de compétition dans
// l'admin », lot A). Colonnes nullables de `competitions` : VIDE = les valeurs
// de repli ci-dessous, c.-à-d. le comportement d'avant ces colonnes.
//
// Module pur et SANS import d'exécution : scripts/daily-match-draw.mjs le charge
// tel quel avec Node. La lecture en base est dans ./readSettings.ts.

/** Les colonnes absentes (migration pas encore appliquée) arrivent `undefined`
 *  avec un `select("*")` : même traitement que NULL. */
export type CompetitionSettingsRow = {
  starts_on?: string | null;
  ends_on?: string | null;
  off_days?: string[] | null;
  publish_from?: string | null;
  publish_window_days?: number | null;
  round_windows?: unknown;
  draw_mode?: string | null;
};

/** Apparition des matchs du « Match du jour » (lib/dates/paris.ts). */
export type PublicationRule = {
  /** Premier jour de publication : les jours qui tomberaient avant sortent ce jour-là. */
  firstPublishDay: string;
  /** Nombre de jours de match visibles en même temps (jour J compris). */
  windowDays: number;
};

/** Tirage du « Match du jour » (lib/dailyMatch/draw.ts). */
export type DrawSettings = {
  firstDay: string;
  lastDay: string;
  /** Jours sans match : aucun tirage auto ni alerte « match manquant ». */
  offDays: readonly string[];
  /** Tirage au sort par le cron ; sinon les affiches sont choisies à la main. */
  randomDraw: boolean;
};

/** Jours NY autorisés par tour de la NBA Cup (lib/competitions/cupWindows.ts). */
export type CupRoundWindows = Readonly<Record<string, readonly string[]>>;

export type CompetitionSettings = {
  publication: PublicationRule;
  draw: DrawSettings;
  cupWindows: CupRoundWindows;
};

// Christmas Cup (décision du 14/12/2026) : du 17 au 25/12, publiée d'un bloc le
// 14/12 à 10h Paris (fenêtre de 12 jours), sans match le 24, affiches choisies à
// la main (un tirage au sort du cron écraserait ce choix).
export const DEFAULT_PUBLICATION_RULE: PublicationRule = { firstPublishDay: "2026-12-14", windowDays: 12 };

export const DEFAULT_DRAW_SETTINGS: DrawSettings = {
  firstDay: "2026-12-17",
  lastDay: "2026-12-25",
  offDays: ["2026-12-24"],
  randomDraw: false,
};

/** Fenêtres officielles de la NBA Cup 2026 (source nba.com). */
export const DEFAULT_CUP_ROUND_WINDOWS: CupRoundWindows = {
  CUP_QUARTERS: ["2026-12-04", "2026-12-05"],
  CUP_SEMIS: ["2026-12-08", "2026-12-09"],
  CUP_FINAL: ["2026-12-11"],
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: unknown): value is string {
  return typeof value === "string" && DAY.test(value);
}

function day(value: unknown, fallback: string): string {
  return isDay(value) ? value : fallback;
}

/** Tours renseignés remplacés ; les autres gardent le repli. */
function cupWindows(value: unknown): CupRoundWindows {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_CUP_ROUND_WINDOWS;
  const custom = Object.entries(value).filter(
    ([, days]) => Array.isArray(days) && days.length > 0 && days.every(isDay),
  ) as [string, string[]][];
  return { ...DEFAULT_CUP_ROUND_WINDOWS, ...Object.fromEntries(custom) };
}

export function resolveCompetitionSettings(row?: CompetitionSettingsRow | null): CompetitionSettings {
  const windowDays = row?.publish_window_days;
  return {
    publication: {
      firstPublishDay: day(row?.publish_from, DEFAULT_PUBLICATION_RULE.firstPublishDay),
      windowDays:
        typeof windowDays === "number" && Number.isInteger(windowDays) && windowDays >= 1
          ? windowDays
          : DEFAULT_PUBLICATION_RULE.windowDays,
    },
    draw: {
      firstDay: day(row?.starts_on, DEFAULT_DRAW_SETTINGS.firstDay),
      lastDay: day(row?.ends_on, DEFAULT_DRAW_SETTINGS.lastDay),
      // Tableau vide = « aucun jour sauté », à distinguer de NULL.
      offDays: Array.isArray(row?.off_days) ? row.off_days.filter(isDay) : DEFAULT_DRAW_SETTINGS.offDays,
      randomDraw: row?.draw_mode === "RANDOM",
    },
    cupWindows: cupWindows(row?.round_windows),
  };
}

/** Règle de publication de chaque compétition, par id. */
export function publicationRules(
  rows: readonly (CompetitionSettingsRow & { id: string })[],
): Map<string, PublicationRule> {
  return new Map(rows.map((row) => [row.id, resolveCompetitionSettings(row).publication]));
}

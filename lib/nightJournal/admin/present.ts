import type { EditionStatus } from "../content";
import type { NightWarning } from "../types";

// Journal de la nuit, Lot 3 : libellés et agrégats d'affichage (purs).

export const STATUS_LABEL: Record<EditionStatus, string> = {
  GENERATING: "Génération en cours",
  DRAFT: "Brouillon",
  BLOCKED: "Bloquée",
  SCHEDULED: "Programmée",
  PUBLISHED: "Publiée",
  EXPIRED: "Expirée",
  ARCHIVED: "Archivée",
  SUPERSEDED: "Remplacée",
};

const WARNING_LABEL: Record<string, string> = {
  ecart_total: "Écart entre les points par élément et le classement",
  match_non_termine: "Match non terminé",
  prono_non_calcule: "Prono non calculé",
  correction_admin: "Corrigé par l'admin",
  bonus_en_attente: "Bonus en attente de résolution",
  bonus_joueur_absent: "Bonus sur un joueur absent du match",
  pas_de_prochain_match: "Aucun prochain match connu",
  doublon_edition: "Une édition existe déjà pour cette date",
  journal_texte_refuse: "Texte du modèle refusé, remplacé par un gabarit",
  journal_ia_erreur: "Erreur du modèle, gabarit utilisé",
  journal_plafond: "Plafond de dépense IA atteint, gabarits utilisés",
  generation_echec: "Échec de la génération",
};

export const warningLabel = (code: string): string => WARNING_LABEL[code] ?? code;

export function splitWarnings(raw: unknown): { blocking: NightWarning[]; others: NightWarning[] } {
  const list = (Array.isArray(raw) ? raw : []).filter((w): w is NightWarning => !!w && typeof w === "object" && typeof (w as NightWarning).code === "string");
  return { blocking: list.filter((w) => w.bloquant), others: list.filter((w) => !w.bloquant) };
}

type Attempt = { costUsd?: number; fallbacks?: number } | null | undefined;

/** Coût (USD) et nombre de textes de repli, cumulés sur les appels ligue + « Ma nuit ». */
export function attemptsTotals(raw: unknown): { costUsd: number; fallbacks: number } {
  const a = (raw && typeof raw === "object" ? raw : {}) as { league?: Attempt; personal?: Attempt };
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return { costUsd: n(a.league?.costUsd) + n(a.personal?.costUsd), fallbacks: n(a.league?.fallbacks) + n(a.personal?.fallbacks) };
}

export const VIEW_SOURCES = ["auto", "push", "email", "history"] as const;
export type ViewSource = (typeof VIEW_SOURCES)[number];
export const VIEW_SOURCE_LABEL: Record<ViewSource, string> = { auto: "Popup", push: "Notification", email: "E-mail", history: "Historique" };

export type ViewStats = { total: number; bySource: Record<ViewSource, number> };

export function viewStats(rows: { source: string }[]): ViewStats {
  const bySource = { auto: 0, push: 0, email: 0, history: 0 } as Record<ViewSource, number>;
  for (const r of rows) if ((VIEW_SOURCES as readonly string[]).includes(r.source)) bySource[r.source as ViewSource] += 1;
  return { total: rows.length, bySource };
}

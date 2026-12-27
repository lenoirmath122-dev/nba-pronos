// Journal de la nuit — CONTRAT PARTAGÉ (18/12/2026), écrit avant les lots
// parallèles 1b (rédaction), 1c (base et génération) et 2 (popup joueur).
// Toute modification de ce fichier change l'interface des trois lots : la
// faire dans une PR à part, pas au détour d'un lot.
//
// Règles communes :
// - Les textes stockés désignent les joueurs de la ligue par des jetons
//   {{u:<uuid>}} (lib/weeklyPopup/tokens.ts : makeToken / detokenize). Le
//   serveur les résout AVANT d'envoyer la vue au client (`names` n'existe
//   pas côté client) : compte supprimé → « un ancien joueur », refus d'être
//   cité → « un joueur discret ».
// - Le rédacteur IA ne voit jamais un pseudo ni un uuid : il reçoit des codes
//   (« Joueur 07 ») et le rédacteur remet les jetons en sortie.
// - Les chiffres (points, rangs, évolution, écarts) viennent du paquet de faits
//   (NightJournalFacts), jamais d'un texte généré.

import type { BonusStatut, Categorie, CompetitionBonusFact, NightJournalFacts, NightWarning, PronoFact, Scenario } from "./types";

// ── Thèmes ───────────────────────────────────────────────────────────────────
export const THEME_KEYS = ["default", "christmas", "nba_cup", "playoffs"] as const;
export type ThemeKey = (typeof THEME_KEYS)[number];

export function isThemeKey(value: string): value is ThemeKey {
  return (THEME_KEYS as readonly string[]).includes(value);
}

// ── Textes ───────────────────────────────────────────────────────────────────
/** Texte pouvant contenir des jetons {{u:<uuid>}}. */
export type TokenText = string;

/** Origine d'un texte : modèle, gabarit de repli, ou retouche de l'admin. */
export type TextSource = "ai" | "template" | "manual";

export const CATEGORIE_LABELS: Record<Categorie, string> = {
  mvp_de_la_nuit: "MVP de la nuit",
  coup_de_genie: "Coup de génie",
  salle_des_brancards: "Salle des brancards",
  le_presque: "Le presque",
  zone_maino: "Zone Maïno",
  le_troupeau: "Le troupeau",
  le_devin_de_l_ecart: "Le devin de l'écart",
  le_combo: "Le combo",
  le_match: "Le match",
};

// ── « La nuit de la ligue » ──────────────────────────────────────────────────
/** Calcul du combo, écrit par le code (jamais par le modèle). */
export type ComboTable = {
  regle: string;
  paliers: { bonsVainqueurs: number; multiplicateur: number; joueurs: number }[];
  /** Un calcul déroulé, pris sur le plus gros gain citable. */
  exemple: TokenText | null;
  /** Tous les joueurs récompensés ; userId null = joueur non mentionnable. */
  lignes: { userId: string | null; pointsDesPronos: number; multiplicateur: number; points: number }[];
};

export type LeagueSection = {
  /** Stable d'une régénération à l'autre (= categorie, ou `match_1`, `match_2`… pour `le_match`). */
  id: string;
  categorie: Categorie;
  surtitre: string;
  titre: TokenText;
  texte: TokenText;
  chute: TokenText;
  featuredUserIds: string[];
  /** Seulement `le_combo`, depuis le 26/12/2026. */
  combo?: ComboTable;
  /** Masquée par l'admin : stockée, jamais affichée. */
  hidden: boolean;
  /** Retouchée à la main : une régénération ne l'écrase pas. */
  locked: boolean;
  source: TextSource;
};

export type LeagueHeadField = "titre" | "chapeau" | "intro" | "bilan";

export type LeagueArticle = {
  titre: TokenText;
  chapeau: TokenText;
  intro: TokenText;
  /** Mot facultatif de Mathieu, affiché signé. */
  motDeMathieu: string | null;
  sections: LeagueSection[];
  bilan: {
    texte: TokenText;
    /** Podium des points de la nuit ; userId null = joueur non mentionnable. */
    podium: { userId: string | null; points: number }[];
    bonus: { reussis: number; tranches: number };
  };
  lockedFields: LeagueHeadField[];
  source: TextSource;
};

// ── « Ma nuit » ──────────────────────────────────────────────────────────────
export type PersonalEditorial = {
  titre: TokenText;
  chapeau: TokenText;
  intro: TokenText;
  chute: TokenText;
  source: TextSource;
};

/** Bandeau et classement : déterministes, copiés du paquet de faits. */
export type PersonalFigures = {
  pointsNuit: number;
  rang: { rang: number; exAequo: boolean; total: number } | null;
  /** Places gagnées (+) ou perdues (−) ; null au premier classement. */
  evolution: number | null;
  premierClassement: boolean;
  bonsVainqueurs: { bons: number; total: number };
  retardSurDevant: number;
  retardSurLeader: number;
};

export type PersonalBonusLine = { enonce: string; statut: BonusStatut; points: number; preuve: string | null };

/** Un match de la nuit vu par le joueur, pronostiqué ou non. */
export type PersonalMatch = {
  matchId: string;
  score: string;
  /** Prono + paris de ce match. */
  points: number;
  prono: PronoFact | null;
  paris: PersonalBonusLine[];
  /** Résultat et fait marquant en une phrase, pour un match sans prono. */
  resume: string;
};

export type PersonalEdition = {
  userId: string;
  scenario: Scenario;
  editorial: PersonalEditorial;
  chiffres: PersonalFigures;
  detail: {
    pronos: PronoFact[];
    bonus: PersonalBonusLine[];
    bonusCompetition: CompetitionBonusFact[];
    /** Tous les matchs de la nuit (à partir de 2) ; absent des anciennes éditions. */
    matchs?: PersonalMatch[];
  };
  /** Le joueur apparaît dans « La nuit de la ligue ». */
  citeDansLaLigue: boolean;
};

// ── « Tous les pronos de la nuit » (liste exhaustive, sans brouillon) ────────
export type AllPronosMatch = {
  matchId: string;
  score: string; // "PHI 111–108 DAL"
  pronos: { userId: string; choix: string; ecartPrevu: number | null; bonVainqueur: boolean | null; points: number }[];
  bonus: { userId: string; enonce: string; statut: BonusStatut; points: number }[];
};

// ── Édition ──────────────────────────────────────────────────────────────────
export const EDITION_STATUSES = [
  "GENERATING",
  "DRAFT",
  "BLOCKED",
  "SCHEDULED",
  "PUBLISHED",
  "EXPIRED",
  "ARCHIVED",
  "SUPERSEDED",
] as const;
export type EditionStatus = (typeof EDITION_STATUSES)[number];

export type PrimaryAction = { kind: "predict" | "leaderboard" | "custom"; label: string; href: string };

/** Contenu d'une édition, stocké en JSONB (`night_journal_editions.content`). */
export type JournalEditionContent = {
  schemaVersion: 1;
  recapDate: string; // YYYY-MM-DD, matin de parution (Europe/Paris)
  competition: { id: string; label: string };
  themeKey: ThemeKey;
  /** Ligne d'édition : « Christmas Cup · vendredi 18 décembre ». */
  editionLabel: string;
  resultats: { matchId: string; score: string }[];
  league: LeagueArticle;
  allPronos: AllPronosMatch[];
  primaryAction: PrimaryAction | null;
  /** Un résultat ou un bonus n'est pas encore arbitré. */
  provisional: boolean;
  /** Semaine habillée, figée à la génération (absente : aucune). */
  week?: { name: string; colors: string[] };
};

// ── Vue joueur (RPC current_night_journal → popup) ───────────────────────────
/** Tout ce que la popup reçoit. Jetons déjà résolus en noms par le serveur. */
export type NightJournalView = {
  editionId: string;
  version: number;
  publishedAt: string;
  /** Vrai dans la fenêtre d'affichage automatique et non encore vue. */
  autoShow: boolean;
  content: JournalEditionContent;
  /** Null : le joueur n'a pas d'édition personnelle (visiteur, nouveau compte). */
  me: PersonalEdition | null;
};

// ── Rédacteur (Lot 1b) appelé par la génération (Lot 1c) ────────────────────
export type EditorialMemoryEntry = {
  recapDate: string;
  titre: string;
  chutes: string[];
  categories: Categorie[];
  featuredUserIds: string[];
  titresPerso: string[];
};

/** Les 7 dernières éditions publiées, la plus récente en dernier. */
export type EditorialMemory = EditorialMemoryEntry[];

export type WriterLog = {
  provider: string;
  model: string;
  promptVersion: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  /** Textes remplacés par un gabarit (sortie invalide, plafond, panne). */
  fallbacks: number;
  warnings: NightWarning[];
};

/**
 * Rédacteur du Journal. Ne lève JAMAIS : en cas d'échec, plafond atteint ou
 * sortie invalide, il rend le gabarit (`source: "template"`) et le signale
 * dans `log.fallbacks` / `log.warnings`.
 */
export interface NightJournalWriter {
  writeLeague(facts: NightJournalFacts, memory: EditorialMemory): Promise<{ article: LeagueArticle; log: WriterLog }>;
  writePersonal(
    facts: NightJournalFacts,
    userIds: string[],
    memory: EditorialMemory,
  ): Promise<{ editions: Record<string, PersonalEditorial>; log: WriterLog }>;
}

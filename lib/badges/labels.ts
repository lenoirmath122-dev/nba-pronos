// Noms et regroupement des badges permanents (SPEC_BADGES_PERMANENTS_V0_1.md
// §4) — SANS dépendance serveur, même contrainte que thresholds.ts.
// Namespace séparé de lib/labels/bets.ts (BET_CATEGORY_OPTIONS notamment) :
// "Duelliste" (badge) ne doit jamais être confondu avec "Comparaison / duel"
// (libellé sérieux du formulaire de pari, même catégorie bet_category
// sous-jacente).
//
// Renommages du 10/08/2026 (révision de l'utilisateur, tableau PDF) :
// Chirurgien->Victorieux, Horloger->Buzzer-beater, Œil de lynx->Money-time,
// Chirurgien (série)->Victorieux (série), Scoreur (série)->Buzzer-beater
// (série), Complétiste->Avant-gardiste. Pilier RETIRÉ (fusionné dans
// Fidèle, migration #28 — cf. thresholds.ts).

import type { BadgeId } from "./thresholds";

export type BadgeCategoryId = "MATCH" | "BRACKET" | "BETS" | "RANKING" | "LOYALTY" | "LEAGUES";

export const BADGE_LABELS: Record<BadgeId, string> = {
  CHIRURGIEN: "Victorieux",
  HORLOGER: "Buzzer-beater",
  OEIL_DE_LYNX: "Money-time",
  METRONOME: "Métronome",
  MACHINE_A_PRONOS: "Machine à pronos",

  CHIRURGIEN_SERIE: "Victorieux (série)",
  SCOREUR_SERIE: "Buzzer-beater (série)",
  VISIONNAIRE: "Visionnaire",
  COMPLETISTE: "Avant-gardiste",
  SANS_FAUTE: "Sans-faute",

  SCOUT: "Scout",
  COMPTABLE: "Comptable",
  TACTICIEN: "Tacticien",
  MINUTEUR: "Minuteur",
  DUELLISTE: "Duelliste",
  CHRONOMETRE: "Chronomètre",
  ASSEMBLEUR: "Assembleur",
  LIMIER: "Limier",
  FANTAISISTE: "Fantaisiste",
  ACCRO_DU_PARI: "Accro du prono",
  MAINO: "Maïno",
  PRUDENT: "Prudent",
  JOUEUR: "Joueur",
  CASSE_COU: "Casse-cou",
  KAMIKAZE: "Kamikaze",
  FOU_FURIEUX: "Fou furieux",

  COLLECTIONNEUR: "Collectionneur",
  PRONOS_MASTER: "Pronos Master",
  BRACKET_MASTER: "Bracket Master",
  PARIS_PERSOS_MASTER: "Paris Persos Master",
  PODIUMISTA: "Podiumista",

  FIDELE: "Fidèle",
  VETERAN: "Vétéran",
  DOYEN: "Doyen",

  SOCIABLE: "Sociable",
};

export const BADGE_DESCRIPTIONS: Record<BadgeId, string> = {
  CHIRURGIEN: "Bons vainqueurs pronostiqués",
  HORLOGER: "Écarts exacts trouvés",
  OEIL_DE_LYNX: "Écarts proches trouvés",
  METRONOME: "Record de bons vainqueurs d'affilée",
  MACHINE_A_PRONOS: "Pronostics soumis, peu importe le résultat",

  CHIRURGIEN_SERIE: "Bons vainqueurs de série pronostiqués",
  SCOREUR_SERIE: "Scores de série exacts",
  VISIONNAIRE: "Affiches de série correctement anticipées",
  COMPLETISTE: "Bracket rempli à 100% au moins une fois",
  SANS_FAUTE: "Tours de bracket sans aucune erreur de vainqueur",

  SCOUT: "Pronos perso gagnés sur un joueur",
  COMPTABLE: "Pronos perso gagnés sur un score ou un total de match",
  TACTICIEN: "Pronos perso gagnés sur une équipe",
  MINUTEUR: "Pronos perso gagnés sur une période de jeu",
  DUELLISTE: "Pronos perso gagnés en comparaison/duel",
  CHRONOMETRE: "Pronos perso gagnés sur le temps de jeu",
  ASSEMBLEUR: "Pronos perso gagnés en combo multi-joueurs",
  LIMIER: "Pronos perso gagnés sur un événement de match",
  FANTAISISTE: "Pronos perso gagnés en fun/hors terrain",
  ACCRO_DU_PARI: "Pronos perso posés, peu importe le résultat",
  MAINO: "Pronos perso fun/hors terrain posés, peu importe le résultat",
  PRUDENT: "Pronos perso tentés en difficulté 1",
  JOUEUR: "Pronos perso tentés en difficulté 2",
  CASSE_COU: "Pronos perso tentés en difficulté 3",
  KAMIKAZE: "Pronos perso tentés en difficulté 4",
  FOU_FURIEUX: "Pronos perso tentés en difficulté 5",

  COLLECTIONNEUR: "Points cumulés, toutes sources confondues",
  PRONOS_MASTER: "Points cumulés issus des pronostics de match",
  BRACKET_MASTER: "Points cumulés issus du bracket",
  PARIS_PERSOS_MASTER: "Points cumulés issus des paris perso",
  PODIUMISTA: "Jours cumulés passés dans le top 3 du classement",

  FIDELE: "Record de participation sans absence, pronostics et pronos confondus",
  VETERAN: "Compétitions distinctes jouées depuis l'inscription",
  DOYEN: "Ancienneté du compte",

  SOCIABLE: "A rejoint ou créé au moins une ligue",
};

export const BADGE_CATEGORIES: { id: BadgeCategoryId; title: string; badges: BadgeId[] }[] = [
  {
    id: "MATCH",
    title: "Pronostics de match",
    badges: ["CHIRURGIEN", "HORLOGER", "OEIL_DE_LYNX", "METRONOME", "MACHINE_A_PRONOS"],
  },
  {
    id: "BRACKET",
    title: "Bracket personnel",
    badges: ["CHIRURGIEN_SERIE", "SCOREUR_SERIE", "VISIONNAIRE", "COMPLETISTE", "SANS_FAUTE"],
  },
  {
    id: "BETS",
    title: "Pronos perso",
    badges: [
      "SCOUT",
      "COMPTABLE",
      "TACTICIEN",
      "MINUTEUR",
      "DUELLISTE",
      "CHRONOMETRE",
      "ASSEMBLEUR",
      "LIMIER",
      "FANTAISISTE",
      "ACCRO_DU_PARI",
      "MAINO",
      "PRUDENT",
      "JOUEUR",
      "CASSE_COU",
      "KAMIKAZE",
      "FOU_FURIEUX",
    ],
  },
  {
    id: "RANKING",
    title: "Classement global",
    badges: ["COLLECTIONNEUR", "PRONOS_MASTER", "BRACKET_MASTER", "PARIS_PERSOS_MASTER", "PODIUMISTA"],
  },
  {
    id: "LOYALTY",
    title: "Fidélité / régularité",
    badges: ["FIDELE", "VETERAN", "DOYEN"],
  },
  {
    id: "LEAGUES",
    title: "Ligues",
    badges: ["SOCIABLE"],
  },
];

// Journal de la nuit, Lot 1a : types de la couche FAITS (pure, sans base).
// Les entrées sont des lignes déjà lues (comme lib/recaps/build.ts) ; les
// sorties sont le paquet fermé que les gabarits (et, au Lot 1b, le modèle)
// reçoivent. Aucun modèle ne calcule un point, un rang ou une évolution.

export type NightTeam = { abbr: string; name: string };

/** Ligne d'un joueur NBA dans la vraie feuille de match (stats_box_scores). */
export type NbaLine = {
  joueur: string;
  equipe: string; // abbr
  points: number;
  rebonds: number;
  passes: number;
  interceptions: number;
  contres: number;
  troisPoints: number;
  tirs: string; // "10 sur 24"
};

export type NightMatchStats = {
  /** Les meilleurs joueurs des deux équipes. */
  meilleurs: NbaLine[];
  dernierPanier: { joueur: string; equipe: string } | null;
  buzzerBeater: boolean;
};

export type NightMatch = {
  id: string;
  status: string; // FINISHED attendu
  home: NightTeam;
  away: NightTeam;
  homeScore: number | null;
  awayScore: number | null;
  wentToOt: boolean;
  quarterScores: { home: number[]; away: number[] } | null;
  /** Chargée seulement les grandes nuits ; absente = feuille pas encore arrivée. */
  stats?: NightMatchStats | null;
};

export type NightPlayer = {
  id: string;
  label: string; // pseudo (ou code anonymisé en test)
  isTest: boolean;
  status: string; // ACTIVE attendu
  popupMentionsOptOut: boolean;
};

export type NightPrediction = {
  playerId: string;
  matchId: string;
  status: string; // DRAFT exclu
  predictedWinner: string; // abbr
  predictedMargin: number | null;
  scored: boolean;
  isWinnerCorrect: boolean | null;
  marginDiff: number | null;
  winnerPoints: number | null;
  marginBonusPoints: number | null;
  /** Inclut déjà l'écart : ne jamais lui ajouter marginBonusPoints. */
  pointsAwarded: number | null;
  adminCorrected: boolean;
};

export type NightBet = {
  playerId: string;
  matchId: string | null;
  description: string;
  status: string; // WON | LOST | VALIDATED (en attente) | DRAFT | CANCELLED | REJECTED
  difficulty: number | null;
  proba: number | null;
  pointsAwarded: number | null;
  resolutionReason: string | null;
  adminCorrected: boolean;
  /** false = le joueur visé n'était pas dans le match ; null/absent = inconnu. */
  subjectInMatch?: boolean | null;
};

/** D'où vient un bonus de compétition (combo : multiplicateur sur les points des pronos). */
export type ComboDetail = { pointsDesPronos: number; bonsVainqueurs: number; multiplicateur: number };
export type CompetitionBonusFact = { label: string; points: number; detail?: ComboDetail };
export type NightCompetitionBonus = { playerId: string; label: string; pointsAwarded: number; detail?: ComboDetail };

/** Ligne de classement. Les trois champs de départage sont ceux du classement de
 *  l'appli (lib/scoring/ranking.ts : bons vainqueurs, écarts exacts, bracket) ;
 *  absents = 0 (rang sur le seul total, comme au Lot 1a). */
export type StandingRow = {
  playerId: string;
  total: number;
  correctMatchWinners?: number;
  exactMargins?: number;
  bracketPoints?: number;
};

export type NightInput = {
  nightId: string;
  competition: { label: string; theme: string };
  recapDate: string; // YYYY-MM-DD
  matches: NightMatch[];
  players: NightPlayer[];
  predictions: NightPrediction[];
  bets: NightBet[];
  competitionBonuses?: NightCompetitionBonus[];
  /** Totaux avant la nuit (snapshot, ou total − points de la nuit). */
  standingsBefore: StandingRow[];
  /** Totaux après la nuit (user_scores.total_points). */
  standingsAfter: StandingRow[];
  nextMatch: { scheduledAt: string; home: NightTeam; away: NightTeam } | null;
  /** Une édition non archivée existe déjà pour cette date. */
  existingEditionForDate?: boolean;
};

export type Scenario =
  | "aucun_prono"
  | "bonus_seul"
  | "zero_point"
  | "sauve_par_le_bonus"
  | "ecart_exact"
  | "sans_faute"
  | "bon_vainqueur"
  | "nuit_mitigee";

export type PronoFact = {
  /** Absent des éditions antérieures au 26/12/2026. */
  matchId?: string;
  match: string; // "PHI 111–108 DAL"
  choix: string;
  ecartPrevu: number | null;
  ecartReel: number | null;
  bonVainqueur: boolean | null;
  ecartExact: boolean;
  pointsVainqueur: number;
  pointsEcart: number;
  pointsTotal: number;
  calcule: boolean;
};

export type BonusStatut = "réussi" | "raté" | "en attente";

export type BonusFact = {
  matchId: string;
  enonce: string;
  statut: BonusStatut;
  points: number;
  preuve: string | null;
  proba: number | null;
  horsMatch: boolean; // joueur visé absent du match
};

export type PlayerNight = {
  id: string;
  label: string;
  mentionnable: boolean;
  points: number;
  pronos: PronoFact[];
  bonus: BonusFact[];
  bonusCompetition: CompetitionBonusFact[];
  rang: { rang: number; exAequo: boolean; total: number } | null;
  rangAvant: number | null;
  /** Places gagnées (+) ou perdues (−), calculé ici ; null au premier classement. */
  evolution: number | null;
  premierClassement: boolean;
  retardSurDevant: number;
  retardSurLeader: number;
  bonsVainqueurs: { bons: number; total: number };
  scenario: Scenario;
};

export type MatchFact = {
  id: string;
  score: string;
  vainqueur: string;
  vainqueurAbbr: string;
  perdant: string;
  ecart: number;
  prolongation: boolean;
  quarts: string | null;
  /** Scores cumulés (domicile-extérieur), calculés ici : le modèle n'additionne rien. */
  miTemps: string | null;
  apresTroisQuarts: string | null;
  stats: NightMatchStats | null;
  choixVainqueur: { abbr: string; n: number }[];
  pronostiqueurs: number;
};

export type Collectif = {
  matchs: MatchFact[];
  participants: number;
  pronosValides: number;
  bonusTranches: number;
  bonusReussis: number;
  bonusEnAttente: number;
  prochainMatch: { iso: string; libelle: string } | null;
};

export type NightWarning = { code: string; bloquant: boolean; detail: string };

export type Categorie =
  | "mvp_de_la_nuit"
  | "coup_de_genie"
  | "salle_des_brancards"
  | "le_presque"
  | "zone_maino"
  | "le_troupeau"
  | "le_devin_de_l_ecart"
  | "le_combo"
  | "le_match";

export type Rubrique = {
  /** Clé unique ; absente = la catégorie (seul `le_match` revient plusieurs fois). */
  id?: string;
  categorie: Categorie;
  /** Surtitre affiché, sinon celui de la catégorie. */
  surtitre?: string;
  joueurs: string[]; // ids
  faits: Record<string, unknown>;
};

export type EditionMemory = { categories: string[]; featured: string[] };

export type Bilan = {
  podium: { joueur: string | null; label: string; points: number }[];
  bonus: string;
  prochainMatch: string | null;
};

export type NightFacts = {
  nuit: string;
  competition: { label: string; theme: string };
  dateParution: string;
  collectif: Collectif;
  joueurs: Record<string, PlayerNight>;
  mentionnables: string[];
};

export type NightJournalFacts = NightFacts & {
  rubriques: Rubrique[];
  bilan: Bilan;
  avertissements: NightWarning[];
  bloque: boolean;
};

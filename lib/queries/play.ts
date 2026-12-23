import { getServerClient } from "@/lib/supabase/server";
import { hiddenSeriesIds } from "@/lib/queries/dailyVisibility";
import { getActiveCompetition, getCompetitionRows, getLiveScoreRows, getUpcomingMatches } from "@/lib/cache/commonData";
import { getAllTeams } from "@/lib/queries/teams";
import { ROUND_LABELS } from "@/lib/labels/rounds";
import { parisDayBoundsUtc, parisDateKey } from "@/lib/dates/paris";
import { resolveCompetitionSettings } from "@/lib/competitions/settings";
import { nyDateString } from "@/lib/dates/newyork";
import { dailyKickoffLabel, type DailyKickoffLabel } from "@/lib/labels/dailyMatch";
import { betDifficultyPoints } from "@/lib/scoring/engine";
import { canReopenBet, isBetStillModifiable } from "@/lib/queries/canReopenBet";
import type { TeamRef } from "@/lib/queries/matches";
import { getTeamFormBySeason } from "@/lib/queries/teamInsights";
import { getMyXmasCombo, type XmasComboView } from "@/lib/queries/competitionBonus";
import type { TeamFormSummary } from "@/lib/teamInsights/types";
import { toAdminCorrection, type AdminCorrection } from "@/lib/queries/adminCorrection";
import { resolveLeagueScope } from "@/lib/queries/leagues";
import { RELEASED_BET_STATUSES, MATCH_SLOT_CAP } from "@/lib/labels/bets";
import type { BetCategory, BetDifficulty } from "@/lib/labels/bets";
import { allowsSeriesBets, type CompetitionType } from "@/lib/competitions/types";
import { loadBetStatLines, type ComboForStatLines } from "@/lib/queries/betStatLines";

// Lecture des 2 onglets de "Jouer" (SPEC_REFONTE_ONGLET_JOUER_V0_1) — fusionne
// l'ancien lib/queries/matches.ts (matchs à venir) + lib/queries/my-predictions.ts
// (matchs verrouillés) + la partie MATCH de l'ancien lib/queries/my-bets.ts
// (quotas + rattachement du pari à SON match, décision 3 de la spec : le
// match décide toujours l'onglet, le pari garde son propre statut).
//
// TeamRef reste importé de lib/queries/matches.ts (§18.1 SPEC_ECRAN_MES_PRONOS,
// jamais redéfini) — ce fichier survit à la refonte réduit à ce seul type,
// partagé par 5 autres modules hors du périmètre de cette refonte
// (admin-results.ts, bets.ts, player-profile.ts, profile.ts, admin-missing.ts).
export type { TeamRef };

export type PredictionViewStatus = "TODO" | "INCOMPLETE" | "READY" | "VALIDATED";
export type MyPredictionState = "FROZEN" | "INCOMPLETE" | "MISSING";
export type MatchLiveState = "STARTED" | "LIVE" | "FINISHED" | "POSTPONED" | "CANCELLED";

/** Prono d'un AUTRE joueur AVANT verrouillage — révélé seulement si isRevealed
 *  (§8 SPEC_ECRAN_MATCHS, reconduit tel quel). */
export type OtherPrediction = {
  userId: string;
  pseudo: string;
  teamAbbreviation: string;
  margin: number;
  adminCorrection: AdminCorrection | null;
  isInactive: boolean;
  /** Énoncé de son pari sur ce match, si visible (mon pari est soumis). */
  bet: string | null;
};

/** Pari visible d'un joueur qui n'a pas (encore) de prono visible. */
export type BetWithoutProno = { userId: string; pseudo: string; description: string };

/** Prono d'un AUTRE joueur APRÈS verrouillage — toujours révélé (§12
 *  SPEC_ECRAN_MES_PRONOS, RLS seule autorité). Forme différente
 *  d'OtherPrediction (points en plus, pas de statut inactif dédié) : les deux
 *  types restent distincts, jamais fusionnés (raison déjà actée avant la
 *  refonte, SPEC_ECRAN_MES_PRONOS_V0_1 §7 commentaire de tête). */
export type RevealedPrediction = {
  userId: string;
  userName: string;
  predictedWinner: TeamRef | null;
  predictedMargin: number | null;
  adminCorrection: AdminCorrection | null;
  points: number | null;
};

export type BetSlotIndicator =
  | { mode: "BINARY"; hasBetOnThisMatch: boolean }
  | { mode: "SERIES_QUOTA"; hasBetOnThisMatch: boolean; usedSlots: number; totalSlots: 3 };

export type CorrectionRequestState = {
  status: "PENDING" | "PROCESSED" | "REJECTED";
  adminReason: string | null;
  createdAt: string;
};

export type MyPrediction = {
  state: MyPredictionState;
  predictedWinner: TeamRef | null;
  predictedMargin: number | null;
  isAutoValidated: boolean;
  adminCorrection: AdminCorrection | null;
  /** Somme déjà faite en base (points_awarded = winnerPoints + marginPoints).
   *  null tant que non scoré — jamais 0. */
  points: number | null;
  /** Composantes du total ci-dessus (18/08/2026, demandé par l'utilisateur —
   *  détail affiché entre parenthèses sur Résultats, PredictionSummary.tsx).
   *  Mêmes conventions que `points` : non-null seulement quand `points`
   *  l'est aussi (les 2 sont scorés ensemble, une seule passe de scoring). */
  winnerPoints: number | null;
  marginPoints: number | null;
};

/** Pari MATCH public d'un AUTRE joueur (0.2.4 §9), reconduit tel quel. */
/** Pari d'un autre joueur sur un match verrouillé (p3-6, feuille de route
 *  Phase 3) -- statut, points et proba exposés pour le détail des paris
 *  réussis demandé à l'alpha, pas seulement la description. */
export type OtherBet = {
  userId: string;
  userName: string;
  description: string;
  status: BetStatusValue;
  difficulty: BetDifficulty;
  pointsAwarded: number | null;
  /** null hors pari calculable (même règle d'affichage que
   *  PlayAssociatedBet.calculatedProba). */
  calculatedProba: number | null;
  /** Points en jeu selon le barème de la compétition (Match du jour : ×0,6). */
  pointsAtStake: number | null;
  /** Justification du règlement (ex. chiffre réel de la stat), null tant que non réglé. */
  resolutionReason: string | null;
  /** Vraies stats des joueurs cités (paris combo réglés), une ligne par joueur. */
  statLines: string[];
};

export type BetStatusValue = "DRAFT" | "SUBMITTED" | "VALIDATED" | "REJECTED" | "WON" | "LOST" | "CANCELLED";

/** Pari MATCH associé à une ligne — TOUS statuts confondus (décision 3 de la
 *  spec : le MATCH décide de l'onglet, le pari garde son propre statut, quel
 *  qu'il soit — un REJETÉ reste ici même si son match est encore à venir). */
export type PlayAssociatedBet = {
  betId: string;
  description: string;
  category: BetCategory;
  difficulty: BetDifficulty;
  isDifficultyValidated: boolean;
  status: BetStatusValue;
  isAdminCorrected: boolean;
  refusalReason: string | null;
  resolutionReason: string | null;
  pointsAwarded: number | null;
  /** VALIDATED + cible FINISHED jamais résolue — cas "pari oublié" (§7
   *  SPEC_ECRAN_MES_PARIS), toujours faux pour une ligne UpcomingMatchRow
   *  (son match, par construction, n'est pas encore joué). */
  isForgottenResolution: boolean;
  /** Dernière requête de correction déposée sur CE pari, quel que soit son
   *  statut (p1-20, feuille de route Phase 1) -- même contrat que
   *  LockedMatchRow.correctionRequest côté prono. Avant ce correctif, seul
   *  un booléen "en attente" existait ici : une fois la requête traitée par
   *  un admin (acceptée OU refusée), le joueur n'avait plus aucun moyen de
   *  savoir ce qu'il en était advenu -- angle mort réel, pas un choix
   *  délibéré (contrairement à l'absence de délai de dépôt, jamais touchée
   *  ici, cf. SPEC_ECRAN_MES_PRONOS_V0_1 §... "pas de délai limite"). */
  correctionRequest: CorrectionRequestState | null;
  /** REJECTED + deadline pas encore passée. Toujours null hors de l'onglet
   *  Mes pronos : bet_deadline_open() ferme la reproposition exactement au
   *  verrouillage du match (§3.3 de la spec, vérification de dépôt §13.3). */
  reproposeHref: string | null;
  /** Structuration IA + proba calculée (Phase 5 Data NBA, 21/08/2026) --
   *  isCalculable=true implique une auto-validation (validatedByAdminId
   *  null), voir update_bet_structuration. Affiché seulement une fois
   *  VALIDATED ou au-delà (jamais DRAFT/SUBMITTED), décidé avec
   *  l'utilisateur pour ne pas influencer son choix avant coup. */
  isCalculable: boolean;
  calculatedProba: number | null;
  suggestedDifficulty: BetDifficulty | null;
  /** Points en jeu selon le barème de la compétition (Match du jour : ×0,6). */
  pointsAtStake: number | null;
  /** VALIDATED, deadline ouverte et aucune modification déjà consommée sur
   *  ce match (table bet_reopenings) : le bouton « Modifier mon pari »
   *  s'affiche. Toujours faux sur une ligne verrouillée. */
  canReopen: boolean;
  /** Pari encore modifiable (SUBMITTED/VALIDATED, deadline ouverte, aucune
   *  modification consommée) : les paris des autres restent cachés, sinon on
   *  pourrait les lire puis réécrire le sien (bet_is_public, même règle). */
  othersBetsHidden: boolean;
};

/** Match PAS ENCORE verrouillé (scheduled_at > now()) — saisie possible. */
export type UpcomingMatchRow = {
  isLocked: false;
  matchId: string;
  seriesId: string;
  scheduledAt: string;
  /** Jour NY + heure Paris, seulement en Match du jour. */
  daily: DailyKickoffLabel | null;
  homeTeam: TeamRef;
  awayTeam: TeamRef;
  /** Forme récente (aide aux débutants) ; null = pas de donnée, rien à afficher. */
  homeForm: TeamFormSummary | null;
  awayForm: TeamFormSummary | null;
  myWinnerTeamId: string | null;
  myMargin: number | null;
  viewStatus: PredictionViewStatus;
  predictedCount: number;
  eligibleCount: number;
  isRevealed: boolean;
  others: OtherPrediction[];
  absentees: string[];
  betsWithoutProno: BetWithoutProno[];
  betSlot: BetSlotIndicator;
  bet: PlayAssociatedBet | null;
};

export type MatchDay = { key: string; label: string; matches: UpcomingMatchRow[] };

/** Match VERROUILLÉ (scheduled_at <= now()) — lecture seule, jamais de
 *  saisie de prono ni de pari (§3.3 : la deadline des deux coïncide). */
export type LockedMatchRow = {
  isLocked: true;
  matchId: string;
  seriesId: string;
  gameNumber: number;
  scheduledAt: string;
  /** Jour NY + heure Paris, seulement en Match du jour. */
  daily: DailyKickoffLabel | null;
  home: TeamRef;
  away: TeamRef;
  homeScore: number | null;
  awayScore: number | null;
  liveState: MatchLiveState;
  prediction: MyPrediction;
  correctionRequest: CorrectionRequestState | null;
  bet: PlayAssociatedBet | null;
  others: RevealedPrediction[];
  absenteeCount: number;
  otherBets: OtherBet[];
};

export type QuotaSummary =
  | { kind: "PLAYOFFS"; seriesId: string; seriesLabel: string; seriesSlotUsed: boolean; matchSlotsUsed: number }
  | { kind: "NBA_CUP"; matchId: string; matchLabel: string; matchSlotUsed: boolean };

export type LiveScore = {
  matchId: string;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
};

export type PlayUpcomingData = {
  competitionId: string;
  competitionType: CompetitionType;
  competitionName: string;
  /** Étendue et taille de la compétition (ligne sous « Jouer ») : Match du
   *  jour seulement, null sinon ou si aucun match n'est connu. */
  competitionSchedule: CompetitionSchedule | null;
  /** Pas encore verrouillés, groupés par jour — ex-écran Matchs. */
  days: MatchDay[];
  /** Au-delà de la fenêtre de 3 jours (repli replié, jamais compté dans
   *  readyCount/le bandeau "Tout valider") — jamais peuplé en saison réelle
   *  (l'horizon de synchro s'arrête à 4 jours), mais un match peut être créé
   *  bien plus loin à l'avance pour une compétition NBA_CUP préparée en
   *  amont (bug réel signalé par l'utilisateur le 28/08/2026 : ces matchs
   *  restaient invisibles jusqu'à J-3, aucune trace qu'ils existent). */
  daysBeyondWindow: MatchDay[];
  /** Scores des matchs EN DIRECT — alimente uniquement le ticker. Les
   *  lignes verrouillées elles-mêmes vivent dans Résultats. */
  liveScores: LiveScore[];
  readyCount: number;
  quotas: QuotaSummary[];
  /** Échéance du bracket d'une NBA Cup (compte à rebours du bandeau) ; null sinon. */
  cupStartsAt?: string | null;
};

export type PlayResultsData = {
  competitionId: string;
  competitionType: CompetitionType;
  rows: LockedMatchRow[];
  hasMore: boolean;
  availableDates: string[];
  availableSeries: { id: string; label: string }[];
  scopeLeagueId: string | null;
  scopeLeagueName: string | null;
  /** Combo de Noël du joueur (Christmas Cup), null sinon. */
  xmasCombo: XmasComboView | null;
};

const FORWARD_WINDOW_DAYS = 3; // ex-WINDOW_DAYS (écran Matchs)
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_RESULTS_LIMIT = 40;
// Aucune convention de fuseau n'existe ailleurs dans le code que Europe/Paris,
// choisi explicitement (le fuseau machine du serveur peut être UTC en
// hébergement) — même choix que les 2 écrans fusionnés.
const DAY_TIMEZONE = "Europe/Paris";

type SupabaseServerClient = Awaited<ReturnType<typeof getServerClient>>;
type CompetitionRow = { id: string; type: CompetitionType };
type TeamRow = { id: string; name: string; abbreviation: string };
type SeriesRow = { id: string; round: string; team1_id: string | null; team2_id: string | null };
type ActiveUserRow = { id: string; pseudo: string };

type BetSourceRow = {
  id: string;
  user_id: string;
  match_id: string | null;
  series_id: string;
  scope: "SERIES" | "MATCH";
  status: BetStatusValue;
  description: string;
  proposed_category: BetCategory;
  validated_category: BetCategory | null;
  proposed_difficulty: BetDifficulty;
  validated_difficulty: BetDifficulty | null;
  is_admin_corrected: boolean;
  refusal_reason: string | null;
  resolution_reason: string | null;
  points_awarded: number | null;
  is_calculable: boolean | null;
  calculated_proba: number | null;
  suggested_difficulty: BetDifficulty | null;
  /** Lu seulement par la requête Résultats (stats réelles des paris combo). */
  structured_combo?: ComboForStatLines | null;
};

function teamRef(row: TeamRow): TeamRef {
  return { id: row.id, abbreviation: row.abbreviation, name: row.name };
}


function seriesLabel(series: SeriesRow | undefined, abbrevById: Map<string, string>): string {
  if (!series) return "";
  const round = ROUND_LABELS[series.round] ?? series.round;
  const team1 = series.team1_id ? abbrevById.get(series.team1_id) : undefined;
  const team2 = series.team2_id ? abbrevById.get(series.team2_id) : undefined;
  return team1 && team2 ? `${round} — ${team1} vs ${team2}` : round;
}

function matchLabel(gameNumber: number, scheduledAt: string | null): string {
  if (!scheduledAt) return `Match ${gameNumber} — date à confirmer`;
  return `Match ${gameNumber} — ${new Intl.DateTimeFormat("fr-FR", {
    timeZone: DAY_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(scheduledAt))}`;
}

/** Construit le bloc pari d'une ligne — TOUS statuts (décision 3). Une cible
 *  déjà FINISHED ne peut jamais se produire sur une ligne pas-encore-
 *  verrouillée (scheduled_at > now() par construction) : `targetFinished` et
 *  `deadlineOpen` sont donc de simples constantes passées par l'appelant,
 *  jamais recalculées ici. */
function toPlayAssociatedBet(
  b: BetSourceRow,
  targetFinished: boolean,
  deadlineOpen: boolean,
  correctionRequestByBetId: Map<string, BetCorrectionRequestRow>,
  competitionType: CompetitionType,
  alreadyReopened = false
): PlayAssociatedBet {
  const cr = correctionRequestByBetId.get(b.id);
  const difficulty = b.validated_difficulty ?? b.proposed_difficulty;
  return {
    betId: b.id,
    description: b.description,
    category: b.validated_category ?? b.proposed_category,
    difficulty,
    isDifficultyValidated: b.validated_difficulty !== null,
    status: b.status,
    isAdminCorrected: b.is_admin_corrected,
    refusalReason: b.refusal_reason,
    resolutionReason: b.resolution_reason,
    pointsAwarded: b.points_awarded,
    isForgottenResolution: b.status === "VALIDATED" && targetFinished,
    correctionRequest: cr ? { status: cr.status, adminReason: cr.admin_reason, createdAt: cr.created_at } : null,
    reproposeHref: b.status === "REJECTED" && deadlineOpen ? `/play/bets/new?matchId=${b.match_id}` : null,
    isCalculable: b.is_calculable ?? false,
    calculatedProba: b.calculated_proba,
    suggestedDifficulty: b.suggested_difficulty,
    // Difficulté validée seulement : la valeur proposée n'est plus choisie par
    // le joueur (valeur neutre), l'afficher promettrait des points faux.
    pointsAtStake: b.validated_difficulty !== null ? (betDifficultyPoints(competitionType)[b.validated_difficulty] ?? null) : null,
    canReopen: canReopenBet(b.status, deadlineOpen, alreadyReopened),
    othersBetsHidden: isBetStillModifiable(b.status, deadlineOpen, alreadyReopened),
  };
}

// ============================================================================
// Onglet "Mes pronos" (à suivre)
// ============================================================================

type UpcomingMatchDbRow = {
  id: string;
  series_id: string;
  scheduled_at: string;
  home_team_id: string | null;
  away_team_id: string | null;
};

type OwnPredictionRow = {
  match_id: string;
  predicted_winner_team_id: string | null;
  predicted_margin: number | null;
  status: "DRAFT" | "VALIDATED" | "LOCKED";
};

// Invité (sans session) : mêmes matchs, aucune donnée personnelle (pronos, paris,
// quotas) ; la RLS laisse lire programme, équipes et paris publics à anon.
export async function getPlayUpcoming(): Promise<PlayUpcomingData | null> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user?.id ?? null;

  const competition = await getActiveCompetition(supabase);
  if (!competition) return null;

  const nowMs = Date.now();
  // Match du jour : fenêtre de publication de la compétition (12 jours pour la
  // Christmas Cup), tous les matchs publiés sont
  // dépliés (et couverts par « Tout valider ») ; +1 jour pour couvrir un coup
  // d'envoi après minuit NY du dernier jour publié.
  const windowDays =
    competition.type === "DAILY_MATCH"
      ? resolveCompetitionSettings((await getCompetitionRows(supabase)).find((c) => c.id === competition.id)).publication
          .windowDays + 1
      : FORWARD_WINDOW_DAYS;
  const windowEndMs = nowMs + windowDays * DAY_MS;

  // Mes pronos = `scheduled_at > now()` uniquement. Tout match commencé
  // (réglé ou non) vit dans Résultats ; seul le ticker garde un oeil sur les
  // matchs EN DIRECT, via une requête légère.
  // Toutes les journées de la compétition (passées comprises) : « Jour N » ne
  // doit pas dépendre de la fenêtre affichée.
  const matchDays = competition.type === "DAILY_MATCH" ? await fetchCompetitionMatchDays(supabase, competition.id) : [];

  const [{ days, daysBeyondWindow, readyCount }, liveScores, quotas] = await Promise.all([
    fetchUpcomingWindow(supabase, userId, competition, windowEndMs, nowMs, matchDays),
    fetchLiveScores(supabase, competition.id),
    userId ? getQuotas(supabase, userId, competition) : Promise.resolve([] as QuotaSummary[]),
  ]);

  return {
    competitionId: competition.id,
    competitionType: competition.type,
    competitionName: competition.name,
    competitionSchedule: competitionSchedule(matchDays),
    days,
    daysBeyondWindow,
    liveScores,
    readyCount,
    quotas,
    cupStartsAt: competition.type === "NBA_CUP" ? competition.bracket_deadline : null,
  };
}

async function fetchLiveScores(supabase: SupabaseServerClient, competitionId: string): Promise<LiveScore[]> {
  const rows = await getLiveScoreRows(supabase, competitionId);
  if (rows.length === 0) return [];

  const abbrevById = new Map(((await getAllTeams()) as TeamRow[]).map((t) => [t.id, t.abbreviation]));
  return rows.map((r) => ({
    matchId: r.id,
    home: abbrevById.get(r.home_team_id) ?? "?",
    away: abbrevById.get(r.away_team_id) ?? "?",
    homeScore: r.home_score,
    awayScore: r.away_score,
  }));
}

async function fetchUpcomingWindow(
  supabase: SupabaseServerClient,
  userId: string | null,
  competition: CompetitionRow,
  windowEndMs: number,
  nowMs: number,
  matchDays: string[]
): Promise<{ days: MatchDay[]; daysBeyondWindow: MatchDay[]; readyCount: number }> {
  // Fenêtre sur scheduled_at UNIQUEMENT, jamais sur matches.status (T4/A8) —
  // le planificateur (30-60 min) laisse un match commencé en SCHEDULED en
  // base près d'une heure ; filtrer sur le statut ferait déborder ou
  // disparaître des matchs au mauvais moment.
  //
  // Plus de borne haute ici (28/08/2026, retiré à la demande de
  // l'utilisateur) : la fenêtre de 3 jours (FORWARD_WINDOW_DAYS) reste le
  // découpage days/daysBeyondWindow ci-dessous, mais TOUS les matchs à venir
  // sont désormais chargés — sans ça, un match créé loin à l'avance (NBA
  // Cup alpha) n'apparaissait NULLE PART avant J-3, pas même dans un repli.
  // Sans effet en saison réelle (l'horizon de synchro s'arrête à 4 jours,
  // ce select ne ramenait déjà quasiment jamais rien au-delà de la fenêtre).
  // Programme commun mis en cache (tag « matches ») ; le masquage des jours
  // non publiés est appliqué ici avec l'heure courante, jamais mis en cache.
  const hiddenIds = new Set(await hiddenSeriesIds(supabase, nowMs));
  const matches: UpcomingMatchDbRow[] = (await getUpcomingMatches(supabase, competition.id, nowMs)).filter(
    (m) => !hiddenIds.has(m.series_id)
  );
  if (matches.length === 0) return { days: [], daysBeyondWindow: [], readyCount: 0 };

  const matchIds = matches.map((m) => m.id);

  const [
    teamsData,
    { data: ownPredictionsData },
    { data: ownBetsData },
    { data: activeUsersData },
    { data: isAdminData },
  ] = await Promise.all([
    getAllTeams(),
    userId
      ? supabase
          .from("match_predictions")
          .select("match_id, predicted_winner_team_id, predicted_margin, status")
          .eq("user_id", userId)
          .in("match_id", matchIds)
      : Promise.resolve({ data: [] as OwnPredictionRow[] }),
    userId
      ? supabase
          .from("bets")
          .select(
            "id, user_id, match_id, series_id, scope, status, description, proposed_category, validated_category, proposed_difficulty, validated_difficulty, is_admin_corrected, refusal_reason, resolution_reason, points_awarded, is_calculable, calculated_proba, suggested_difficulty"
          )
          .eq("user_id", userId)
          .eq("competition_id", competition.id)
          .eq("scope", "MATCH")
          .in("match_id", matchIds)
      : Promise.resolve({ data: [] as BetSourceRow[] }),
    supabase.from("users").select("id, pseudo").eq("status", "ACTIVE"),
    supabase.rpc("is_admin"),
  ]);

  const teams = new Map(((teamsData ?? []) as TeamRow[]).map((t) => [t.id, teamRef(t)]));
  const ownPredictionByMatch = new Map(
    ((ownPredictionsData ?? []) as OwnPredictionRow[]).map((row) => [row.match_id, row])
  );
  const ownBets = (ownBetsData ?? []) as BetSourceRow[];
  const ownBetByMatch = new Map(ownBets.map((b) => [b.match_id as string, b]));
  // Matchs où le joueur a déjà consommé sa modification unique (une requête
  // pour toute la page, seulement s'il a au moins un pari validé).
  const reopenedMatchIds = new Set<string>();
  if (userId && ownBets.some((b) => b.status === "VALIDATED" || b.status === "SUBMITTED")) {
    const { data: reopenedData } = await supabase
      .from("bet_reopenings")
      .select("target_id")
      .eq("user_id", userId)
      .in("target_id", matchIds);
    for (const r of (reopenedData ?? []) as { target_id: string }[]) reopenedMatchIds.add(r.target_id);
  }
  const activeUsers = (activeUsersData ?? []) as ActiveUserRow[];
  const eligibleCount = activeUsers.length;
  const isAdmin = Boolean(isAdminData);
  const pseudoByActiveId = new Map(activeUsers.map((u) => [u.id, u.pseudo]));

  // Paris des autres : la RLS (bet_is_public) ne les expose avant le coup
  // d'envoi que si MON pari sur ce match est soumis ET plus modifiable
  // (modification unique déjà consommée) ; statuts publics seulement (un
  // admin voit tout via la RLS, on filtre donc aussi ici).
  const submittedBetMatchIds = ownBets
    .filter(
      (b) =>
        b.match_id &&
        ["SUBMITTED", "VALIDATED", "WON", "LOST"].includes(b.status) &&
        !isBetStillModifiable(b.status, true, reopenedMatchIds.has(b.match_id))
    )
    .map((b) => b.match_id as string);
  const { data: otherBetsData } =
    submittedBetMatchIds.length > 0
      ? await supabase
          .from("bets")
          .select("user_id, match_id, description")
          .eq("scope", "MATCH")
          .in("match_id", submittedBetMatchIds)
          .neq("user_id", userId ?? "")
          .in("status", ["VALIDATED", "WON", "LOST"])
      : { data: [] as { user_id: string; match_id: string; description: string }[] };
  const otherBetsByMatch = new Map<string, { user_id: string; description: string }[]>();
  for (const b of (otherBetsData ?? []) as { user_id: string; match_id: string; description: string }[]) {
    const list = otherBetsByMatch.get(b.match_id) ?? [];
    list.push(b);
    otherBetsByMatch.set(b.match_id, list);
  }

  // predictedCount (X) : fonction SECURITY DEFINER (migration #6) — un simple
  // count() en session joueur sous-compterait tant que l'appelant n'a pas
  // lui-même validé sur CE match précis (même RLS que has_committed_prediction).
  const predictedCounts = await Promise.all(
    matches.map((m) => supabase.rpc("count_committed_predictions", { p_match: m.id }))
  );
  const predictedCountByMatch = new Map(matches.map((m, i) => [m.id, (predictedCounts[i].data as number) ?? 0]));

  // Slots de paris consommés par série (Playoffs) — calculé sur les seuls
  // paris MATCH visibles dans CETTE fenêtre (comme l'écran Matchs d'origine) ;
  // les quotas globaux (bandeau, §3.3 de la spec) sont calculés séparément
  // par getQuotas() sur TOUTE la compétition, pas seulement cette fenêtre.
  const usedSlotsBySeries = new Map<string, number>();
  for (const bet of ownBets) {
    if (!RELEASED_BET_STATUSES.has(bet.status)) {
      usedSlotsBySeries.set(bet.series_id, (usedSlotsBySeries.get(bet.series_id) ?? 0) + 1);
    }
  }

  const isDailyMatch = competition.type === "DAILY_MATCH";
  const cards: UpcomingMatchRow[] = [];
  // Lue une seule fois (≤ 30 lignes, en cache) ; ne casse jamais l'écran.
  const formByTricode = await getTeamFormBySeason().catch(() => new Map<string, TeamFormSummary>());
  for (const match of matches) {
    const own = ownPredictionByMatch.get(match.id);
    const viewStatus = deriveViewStatus(own);
    const isRevealed = isAdmin || own?.status === "VALIDATED";

    // Confidentialité dans la requête, pas dans le rendu (patron getBracket) :
    // others/absentees ne sont même pas demandés tant que isRevealed est faux.
    const betByUser = new Map((otherBetsByMatch.get(match.id) ?? []).map((b) => [b.user_id, b.description]));
    const { others, absentees } = isRevealed
      ? await getRevealedContent(supabase, match.id, userId ?? "", activeUsers, teams, betByUser)
      : { others: [] as OtherPrediction[], absentees: [] as string[] };

    const homeTeam = match.home_team_id ? teams.get(match.home_team_id) : undefined;
    const awayTeam = match.away_team_id ? teams.get(match.away_team_id) : undefined;
    if (!homeTeam || !awayTeam) continue; // garde défensive, ne devrait pas arriver (FK not null en pratique)

    const ownBet = ownBetByMatch.get(match.id);
    const hasBetOnThisMatch = Boolean(ownBet && !RELEASED_BET_STATUSES.has(ownBet.status));
    const betSlot: BetSlotIndicator =
      allowsSeriesBets(competition.type)
        ? {
            mode: "SERIES_QUOTA",
            hasBetOnThisMatch,
            usedSlots: usedSlotsBySeries.get(match.series_id) ?? 0,
            totalSlots: MATCH_SLOT_CAP as 3,
          }
        : { mode: "BINARY", hasBetOnThisMatch };

    cards.push({
      isLocked: false,
      matchId: match.id,
      seriesId: match.series_id,
      scheduledAt: match.scheduled_at,
      daily: isDailyMatch ? dailyKickoffLabel(match.scheduled_at) : null,
      homeTeam,
      awayTeam,
      homeForm: formByTricode.get(homeTeam.abbreviation) ?? null,
      awayForm: formByTricode.get(awayTeam.abbreviation) ?? null,
      myWinnerTeamId: own?.predicted_winner_team_id ?? null,
      myMargin: own?.predicted_margin ?? null,
      viewStatus,
      predictedCount: predictedCountByMatch.get(match.id) ?? 0,
      eligibleCount,
      isRevealed,
      others,
      absentees,
      betsWithoutProno: betsWithoutProno(
        otherBetsByMatch.get(match.id) ?? [],
        new Set(others.map((o) => o.userId)),
        pseudoByActiveId
      ),
      betSlot,
      // targetFinished=false, deadlineOpen=true : garanti par construction,
      // cette ligne vient de la fenêtre scheduled_at > now() (§3.3).
      //
      // RELEASED (CANCELLED/REJECTED) exclu ici (bug réel corrigé le
      // 22/08/2026, signalé par l'utilisateur -- un pari retiré par le
      // joueur lui-même restait affiché en lecture seule sur cette carte
      // NON verrouillée, empêchant d'en soumettre un nouveau) : cohérent
      // avec hasBetOnThisMatch ci-dessus, qui traite déjà un pari relâché
      // comme un slot libre -- match.bet doit suivre la même règle pour
      // qu'InlineBetForm affiche le déclencheur "Proposer un pari" plutôt
      // que BetBlock en lecture seule sur l'ancien pari. Sans effet sur les
      // lignes VERROUILLÉES (ci-dessous, l.837) : la fenêtre de pari y est
      // de toute façon fermée, l'historique reste affiché tel quel.
      bet: ownBet && !RELEASED_BET_STATUSES.has(ownBet.status) ? toPlayAssociatedBet(ownBet, false, true, new Map(), competition.type, reopenedMatchIds.has(match.id)) : null,
    });
  }

  const nearCards = cards.filter((c) => Date.parse(c.scheduledAt) <= windowEndMs);
  const farCards = cards.filter((c) => Date.parse(c.scheduledAt) > windowEndMs);
  const days = groupByDay(nearCards, nowMs, isDailyMatch, matchDays);
  // daysBeyondWindow volontairement exclu du décompte "prêt" : le bandeau
  // "Tout valider" ne doit agir que sur ce qui est déjà visible sans dépli.
  const daysBeyondWindow = groupByDay(farCards, nowMs, isDailyMatch, matchDays);
  const readyCount = nearCards.filter((c) => c.viewStatus === "READY").length;
  return { days, daysBeyondWindow, readyCount };
}

function deriveViewStatus(own: OwnPredictionRow | undefined): PredictionViewStatus {
  if (!own) return "TODO";
  if (own.status === "VALIDATED") return "VALIDATED";
  const fieldsSet = (own.predicted_winner_team_id !== null ? 1 : 0) + (own.predicted_margin !== null ? 1 : 0);
  return fieldsSet === 2 ? "READY" : "INCOMPLETE";
}

function betsWithoutProno(
  bets: { user_id: string; description: string }[],
  withProno: Set<string>,
  pseudoById: Map<string, string>
): BetWithoutProno[] {
  return bets
    .filter((b) => !withProno.has(b.user_id) && pseudoById.has(b.user_id))
    .map((b) => ({ userId: b.user_id, pseudo: pseudoById.get(b.user_id)!, description: b.description }))
    .sort((a, b) => a.pseudo.localeCompare(b.pseudo));
}

async function getRevealedContent(
  supabase: SupabaseServerClient,
  matchId: string,
  ownUserId: string,
  activeUsers: ActiveUserRow[],
  teams: Map<string, TeamRef>,
  betByUser: Map<string, string>
): Promise<{ others: OtherPrediction[]; absentees: string[] }> {
  const { data: rowsData } = await supabase
    .from("match_predictions")
    .select("user_id, predicted_winner_team_id, predicted_margin, corrected_by_admin_id, correction_reason")
    .eq("match_id", matchId)
    .neq("status", "DRAFT");

  type Row = {
    user_id: string;
    predicted_winner_team_id: string | null;
    predicted_margin: number | null;
    corrected_by_admin_id: string | null;
    correction_reason: string | null;
  };
  const rows = (rowsData ?? []) as Row[];
  const committedUserIds = new Set(rows.map((r) => r.user_id));

  const userIds = rows.map((r) => r.user_id);
  const adminIds = rows.filter((r) => r.corrected_by_admin_id).map((r) => r.corrected_by_admin_id!);
  const pseudoNeededIds = [...new Set([...userIds, ...adminIds])];
  const { data: profilesData } =
    pseudoNeededIds.length > 0
      ? await supabase.from("users").select("id, pseudo, status").in("id", pseudoNeededIds)
      : { data: [] as { id: string; pseudo: string; status: string }[] };
  const profileById = new Map((profilesData ?? []).map((p) => [p.id, p]));
  const pseudoById = new Map((profilesData ?? []).map((p) => [p.id, p.pseudo]));

  const others: OtherPrediction[] = rows
    .filter((row) => row.user_id !== ownUserId)
    .map((row) => {
      const profile = profileById.get(row.user_id);
      const team = row.predicted_winner_team_id ? teams.get(row.predicted_winner_team_id) : undefined;
      return {
        userId: row.user_id,
        pseudo: profile?.pseudo ?? "",
        teamAbbreviation: team?.abbreviation ?? "?",
        margin: row.predicted_margin ?? 0,
        adminCorrection: toAdminCorrection(row.corrected_by_admin_id, row.correction_reason, pseudoById),
        isInactive: profile?.status === "DISABLED",
        bet: betByUser.get(row.user_id) ?? null,
      };
    })
    .sort((a, b) => a.pseudo.localeCompare(b.pseudo));

  const absentees = activeUsers
    .filter((u) => !committedUserIds.has(u.id))
    .map((u) => u.pseudo)
    .sort((a, b) => a.localeCompare(b));

  return { others, absentees };
}

/** Jour NY de chaque match de la compétition (un par match, triés). Vide en
 *  cas d'erreur : libellés sans numéro et ligne réduite au nom. */
async function fetchCompetitionMatchDays(supabase: SupabaseServerClient, competitionId: string): Promise<string[]> {
  const { data } = await supabase
    .from("matches")
    .select("scheduled_at")
    .eq("competition_id", competitionId)
    .neq("status", "CANCELLED");
  return ((data ?? []) as { scheduled_at: string }[]).map((m) => nyDateString(new Date(m.scheduled_at))).sort();
}

export type CompetitionSchedule = { firstDay: string; lastDay: string; matchCount: number };

export function competitionSchedule(matchDays: string[]): CompetitionSchedule | null {
  if (matchDays.length === 0) return null;
  return { firstDay: matchDays[0], lastDay: matchDays[matchDays.length - 1], matchCount: matchDays.length };
}

/** « Christmas Cup · 17–25 déc. · 12 matchs · gratuit » ; sans calendrier, le nom seul. */
export function competitionTagline(name: string, schedule: CompetitionSchedule | null): string {
  if (!schedule) return name;
  const { firstDay, lastDay, matchCount } = schedule;
  const format = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...options }).format(new Date(`${day}T12:00:00Z`));
  const full = (day: string) => format(day, { day: "numeric", month: "short" });
  const range =
    firstDay === lastDay
      ? full(lastDay)
      : firstDay.slice(0, 7) === lastDay.slice(0, 7)
        ? `${format(firstDay, { day: "numeric" })}–${full(lastDay)}`
        : `${full(firstDay)} – ${full(lastDay)}`;
  return `${name} · ${range} · ${matchCount} match${matchCount > 1 ? "s" : ""} · gratuit`;
}

/** Titre d'une journée de Match du jour : « Jour 4 · Match du 20/12 »,
 *  « Christmas Day · Match du 25/12 ». `key` = jour NY. */
export function dailyDayLabel(key: string, matchDays: string[]): string {
  const base = `Match du ${key.slice(8)}/${key.slice(5, 7)}`;
  if (key.endsWith("-12-25")) return `Christmas Day · ${base}`;
  const index = [...new Set(matchDays)].sort().indexOf(key);
  return index < 0 ? base : `Jour ${index + 1} · ${base}`;
}

function groupByDay(cards: UpcomingMatchRow[], nowMs: number, byNyDay = false, matchDays: string[] = []): MatchDay[] {
  const todayKey = parisDateKey(nowMs);
  const tomorrowKey = parisDateKey(nowMs + DAY_MS);

  const groups = new Map<string, MatchDay>();
  for (const card of cards) {
    const cardMs = Date.parse(card.scheduledAt);
    // Match du jour : un match du 20/10 NY se joue le 21/10 à Paris. Regrouper
    // par jour de Paris l'afficherait sous « Demain » alors que la carte dit
    // « Match du 20/10 » : on regroupe par jour NY, sous le même titre.
    const key = byNyDay ? nyDateString(new Date(cardMs)) : parisDateKey(cardMs);
    let group = groups.get(key);
    if (!group) {
      group = { key, label: byNyDay ? dailyDayLabel(key, matchDays) : dayLabel(key, todayKey, tomorrowKey, cardMs), matches: [] };
      groups.set(key, group);
    }
    group.matches.push(card);
  }
  // cards déjà triées par scheduledAt croissant (requête) -> l'ordre
  // d'insertion des groupes est déjà chronologique.
  return [...groups.values()];
}

function dayLabel(key: string, todayKey: string, tomorrowKey: string, ms: number): string {
  if (key === todayKey) return "Ce soir";
  if (key === tomorrowKey) return "Demain";
  const weekday = new Intl.DateTimeFormat("fr-FR", { timeZone: DAY_TIMEZONE, weekday: "long" }).format(new Date(ms));
  // Mois + année (28/08/2026, demandé par l'utilisateur) : "Dimanche 20" seul
  // devient ambigu dès qu'un match est créé loin à l'avance (NBA Cup alpha,
  // daysBeyondWindow) -- sans ça, rien ne distingue un dimanche 20 de ce
  // mois-ci de celui d'un autre mois/année.
  const dayNum = new Intl.DateTimeFormat("fr-FR", { timeZone: DAY_TIMEZONE, day: "numeric" }).format(new Date(ms));
  const month = new Intl.DateTimeFormat("fr-FR", { timeZone: DAY_TIMEZONE, month: "short" }).format(new Date(ms));
  const year = new Intl.DateTimeFormat("fr-FR", { timeZone: DAY_TIMEZONE, year: "numeric" }).format(new Date(ms));
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${dayNum} ${month} ${year}`;
}

// ============================================================================
// Lignes VERROUILLÉES — de l'onglet "Résultats" (rows). Fusion de la logique de lib/queries/my-predictions.ts.
// ============================================================================

type LockedMatchDbRow = {
  id: string;
  series_id: string;
  game_number: number;
  scheduled_at: string;
  home_team_id: string | null;
  away_team_id: string | null;
  status: "SCHEDULED" | "IN_PROGRESS" | "FINISHED" | "POSTPONED" | "CANCELLED";
  home_score: number | null;
  away_score: number | null;
};

type PredictionRow = {
  id: string;
  user_id: string;
  match_id: string;
  predicted_winner_team_id: string | null;
  predicted_margin: number | null;
  is_auto_validated: boolean;
  corrected_by_admin_id: string | null;
  correction_reason: string | null;
  points_awarded: number | null;
  winner_points: number | null;
  margin_bonus_points: number | null;
  scored_at: string | null;
};

type CorrectionRequestRow = {
  target_match_prediction_id: string;
  status: "PENDING" | "PROCESSED" | "REJECTED";
  admin_reason: string | null;
  created_at: string;
};

type BetCorrectionRequestRow = {
  target_bet_id: string;
  status: "PENDING" | "PROCESSED" | "REJECTED";
  admin_reason: string | null;
  created_at: string;
};

/** Complétude d'un prono — jamais sa présence, jamais son statut brut (règle
 *  non négociable, SPEC_ECRAN_MES_PRONOS_V0_1 §10.4). */
function isComplete(p: PredictionRow): boolean {
  return p.predicted_winner_team_id !== null && p.predicted_margin !== null;
}

function toLiveState(status: LockedMatchDbRow["status"]): MatchLiveState {
  switch (status) {
    case "IN_PROGRESS":
      return "LIVE";
    case "FINISHED":
      return "FINISHED";
    case "POSTPONED":
      return "POSTPONED";
    case "CANCELLED":
      return "CANCELLED";
    case "SCHEDULED":
      // Verrouillé (scheduled_at <= now(), garanti par la sélection) mais le
      // planificateur (30-60 min) n'est pas encore passé dessus — latence
      // assumée (§5.4 SPEC_ECRAN_MES_PRONOS).
      return "STARTED";
  }
}

function toMyPrediction(
  own: PredictionRow | undefined,
  teams: Map<string, TeamRef>,
  pseudoById: Map<string, string>
): MyPrediction {
  if (!own) {
    return {
      state: "MISSING",
      predictedWinner: null,
      predictedMargin: null,
      isAutoValidated: false,
      adminCorrection: null,
      points: null,
      winnerPoints: null,
      marginPoints: null,
    };
  }
  const complete = isComplete(own);
  const state: MyPredictionState = complete
    ? "FROZEN"
    : own.predicted_winner_team_id === null && own.predicted_margin === null
      ? "MISSING" // ligne vide laissée par la voie A — jamais INCOMPLETE
      : "INCOMPLETE";
  return {
    state,
    predictedWinner: own.predicted_winner_team_id ? (teams.get(own.predicted_winner_team_id) ?? null) : null,
    predictedMargin: own.predicted_margin,
    isAutoValidated: own.is_auto_validated,
    adminCorrection: toAdminCorrection(own.corrected_by_admin_id, own.correction_reason, pseudoById),
    points: own.scored_at === null ? null : own.points_awarded,
    winnerPoints: own.scored_at === null ? null : own.winner_points,
    marginPoints: own.scored_at === null ? null : own.margin_bonus_points,
  };
}

function toRevealedPrediction(p: PredictionRow, teams: Map<string, TeamRef>, pseudoById: Map<string, string>): RevealedPrediction {
  return {
    userId: p.user_id,
    userName: pseudoById.get(p.user_id) ?? "",
    predictedWinner: p.predicted_winner_team_id ? (teams.get(p.predicted_winner_team_id) ?? null) : null,
    predictedMargin: p.predicted_margin,
    adminCorrection: toAdminCorrection(p.corrected_by_admin_id, p.correction_reason, pseudoById),
    points: p.scored_at === null ? null : p.points_awarded,
  };
}

type LeagueScope = { id: string; name: string; memberUserIds: Set<string> };

/** Récupère les lignes verrouillées (`scheduled_at <= now`, terminées ou
 *  non : STARTED, LIVE, POSTPONED, FINISHED, CANCELLED) pour l'onglet
 *  "Résultats", avec `dateRange` optionnel pour le filtre `?date=`. Le
 *  partage avec "Mes pronos" se fait sur l'heure, jamais sur matches.status. */
async function fetchLockedRows(
  supabase: SupabaseServerClient,
  userId: string | null,
  competition: CompetitionRow,
  criteria: { dateRange?: { gte: string; lt?: string }; seriesId?: string },
  scope: LeagueScope | null,
  limit?: number
): Promise<{ rows: LockedMatchRow[]; hasMore: boolean }> {
  let query = supabase
    .from("matches")
    .select("id, series_id, game_number, scheduled_at, home_team_id, away_team_id, status, home_score, away_score")
    .eq("competition_id", competition.id)
    .not("scheduled_at", "is", null)
    .order("scheduled_at", { ascending: false });

  // Miroir exact de fetchUpcomingWindow (`scheduled_at > now`) : aucun match
  // dans les deux onglets, aucun filtre sur matches.status.
  query = query.lte("scheduled_at", new Date().toISOString());
  if (criteria.seriesId) query = query.eq("series_id", criteria.seriesId);
  if (criteria.dateRange) {
    query = query.gte("scheduled_at", criteria.dateRange.gte);
    if (criteria.dateRange.lt) query = query.lt("scheduled_at", criteria.dateRange.lt);
  }

  // limit+1 pour détecter hasMore sans requête de comptage séparée.
  const { data: pageData } = limit ? await query.limit(limit + 1) : await query;
  const page = (pageData ?? []) as LockedMatchDbRow[];
  const hasMore = limit ? page.length > limit : false;
  const matches = limit && hasMore ? page.slice(0, limit) : page;

  if (matches.length === 0) return { rows: [], hasMore: false };

  const matchIds = matches.map((m) => m.id);

  const [teamsData, { data: predictionsData }, { data: betsData }, { data: activeUsersData }] = await Promise.all([
    getAllTeams(),
    supabase
      .from("match_predictions")
      .select(
        "id, user_id, match_id, predicted_winner_team_id, predicted_margin, is_auto_validated, corrected_by_admin_id, correction_reason, points_awarded, winner_points, margin_bonus_points, scored_at"
      )
      .in("match_id", matchIds),
    // PAS de filtre user_id (révélation publique 0.2.4 §9) : RLS bet_is_public()
    // renvoie déjà mon pari + les paris PUBLICS des autres, jamais un pari
    // privé d'un autre (C-6, jamais re-filtré ici).
    supabase
      .from("bets")
      .select(
        "id, user_id, match_id, series_id, scope, status, description, proposed_category, validated_category, proposed_difficulty, validated_difficulty, is_admin_corrected, refusal_reason, resolution_reason, points_awarded, is_calculable, calculated_proba, suggested_difficulty, structured_combo"
      )
      .eq("competition_id", competition.id)
      .eq("scope", "MATCH")
      .in("match_id", matchIds),
    supabase.from("users").select("id, pseudo").eq("status", "ACTIVE"),
  ]);

  const teams = new Map(((teamsData ?? []) as TeamRow[]).map((t) => [t.id, teamRef(t)]));
  const predictions = (predictionsData ?? []) as PredictionRow[];
  const bets = (betsData ?? []) as BetSourceRow[];
  const activeUsers = ((activeUsersData ?? []) as ActiveUserRow[]).filter((u) => !scope || scope.memberUserIds.has(u.id));

  const otherAuthorIds = new Set(predictions.filter((p) => p.user_id !== userId && isComplete(p)).map((p) => p.user_id));
  const adminIds = new Set(predictions.filter((p) => p.corrected_by_admin_id).map((p) => p.corrected_by_admin_id!));
  const betAuthorIds = new Set(bets.map((b) => b.user_id));

  const pseudoNeededIds = [...new Set([...otherAuthorIds, ...adminIds, ...betAuthorIds])];
  const { data: profilesData } =
    pseudoNeededIds.length > 0
      ? await supabase.from("users").select("id, pseudo").in("id", pseudoNeededIds)
      : { data: [] as { id: string; pseudo: string }[] };
  const pseudoById = new Map((profilesData ?? []).map((row) => [row.id as string, row.pseudo as string]));

  const ownPredictionIds = predictions.filter((p) => p.user_id === userId).map((p) => p.id);
  const { data: correctionRequestsData } =
    ownPredictionIds.length > 0
      ? await supabase
          .from("correction_requests")
          .select("target_match_prediction_id, status, admin_reason, created_at")
          .in("target_match_prediction_id", ownPredictionIds)
          .order("created_at", { ascending: false })
      : { data: [] as CorrectionRequestRow[] };
  const correctionRequestByPredictionId = new Map<string, CorrectionRequestRow>();
  for (const row of (correctionRequestsData ?? []) as CorrectionRequestRow[]) {
    if (!correctionRequestByPredictionId.has(row.target_match_prediction_id)) {
      correctionRequestByPredictionId.set(row.target_match_prediction_id, row);
    }
  }

  // Requêtes de correction sur MES paris de ces matchs — TOUS statuts (p1-20,
  // feuille de route Phase 1), pas seulement PENDING : le joueur doit pouvoir
  // voir le sort d'une requête déjà traitée, même contrat que
  // correctionRequestByPredictionId ci-dessus côté prono.
  const ownBetIds = bets.filter((b) => b.user_id === userId).map((b) => b.id);
  const { data: betCrData } =
    ownBetIds.length > 0
      ? await supabase
          .from("correction_requests")
          .select("target_bet_id, status, admin_reason, created_at")
          .eq("requester_user_id", userId ?? "")
          .in("target_bet_id", ownBetIds)
          .order("created_at", { ascending: false })
      : { data: [] as BetCorrectionRequestRow[] };
  const correctionRequestByBetId = new Map<string, BetCorrectionRequestRow>();
  for (const row of (betCrData ?? []) as BetCorrectionRequestRow[]) {
    if (!correctionRequestByBetId.has(row.target_bet_id)) {
      correctionRequestByBetId.set(row.target_bet_id, row);
    }
  }

  const predictionsByMatch = new Map<string, PredictionRow[]>();
  for (const p of predictions) {
    const list = predictionsByMatch.get(p.match_id) ?? [];
    list.push(p);
    predictionsByMatch.set(p.match_id, list);
  }
  const betByMatch = new Map(bets.filter((b) => b.user_id === userId).map((b) => [b.match_id as string, b]));

  const statLinesByBetId = await loadBetStatLines(
    bets
      .filter((b) => b.user_id !== userId && b.match_id && (b.status === "WON" || b.status === "LOST"))
      .map((b) => ({ id: b.id, matchId: b.match_id!, combo: b.structured_combo ?? null }))
  );
  const otherBetsByMatch = new Map<string, OtherBet[]>();
  for (const b of bets) {
    if (b.user_id === userId || !b.match_id) continue;
    if (scope && !scope.memberUserIds.has(b.user_id)) continue;
    const list = otherBetsByMatch.get(b.match_id) ?? [];
    list.push({
      userId: b.user_id,
      userName: pseudoById.get(b.user_id) ?? "",
      description: b.description,
      status: b.status,
      difficulty: b.validated_difficulty ?? b.proposed_difficulty,
      pointsAwarded: b.points_awarded,
      calculatedProba: b.is_calculable ? b.calculated_proba : null,
      pointsAtStake: b.validated_difficulty !== null ? (betDifficultyPoints(competition.type)[b.validated_difficulty] ?? null) : null,
      resolutionReason: b.resolution_reason,
      statLines: statLinesByBetId.get(b.id) ?? [],
    });
    otherBetsByMatch.set(b.match_id, list);
  }
  for (const list of otherBetsByMatch.values()) list.sort((a, b) => a.userName.localeCompare(b.userName));

  const rows: LockedMatchRow[] = [];
  for (const match of matches) {
    const homeTeam = match.home_team_id ? teams.get(match.home_team_id) : undefined;
    const awayTeam = match.away_team_id ? teams.get(match.away_team_id) : undefined;
    if (!homeTeam || !awayTeam) continue;

    const matchPredictions = predictionsByMatch.get(match.id) ?? [];
    const own = matchPredictions.find((p) => p.user_id === userId);

    const others: RevealedPrediction[] = matchPredictions
      .filter((p) => p.user_id !== userId && isComplete(p))
      .filter((p) => !scope || scope.memberUserIds.has(p.user_id))
      .map((p) => toRevealedPrediction(p, teams, pseudoById))
      .sort((a, b) => a.userName.localeCompare(b.userName));

    const committedUserIds = new Set(matchPredictions.filter(isComplete).map((p) => p.user_id));
    const absenteeCount = activeUsers.filter((u) => !committedUserIds.has(u.id)).length;

    const correctionRequestRow = own ? correctionRequestByPredictionId.get(own.id) : undefined;
    const ownBet = betByMatch.get(match.id);

    rows.push({
      isLocked: true,
      matchId: match.id,
      seriesId: match.series_id,
      gameNumber: match.game_number,
      scheduledAt: match.scheduled_at,
      daily: competition.type === "DAILY_MATCH" ? dailyKickoffLabel(match.scheduled_at) : null,
      home: homeTeam,
      away: awayTeam,
      homeScore: match.home_score,
      awayScore: match.away_score,
      liveState: toLiveState(match.status),
      prediction: toMyPrediction(own, teams, pseudoById),
      correctionRequest: correctionRequestRow
        ? { status: correctionRequestRow.status, adminReason: correctionRequestRow.admin_reason, createdAt: correctionRequestRow.created_at }
        : null,
      // targetFinished=match.status==="FINISHED", deadlineOpen=false : une
      // ligne verrouillée a toujours scheduled_at <= now(), donc
      // bet_deadline_open() est toujours fermée (§3.3, vérif §13.3).
      bet: ownBet ? toPlayAssociatedBet(ownBet, match.status === "FINISHED", false, correctionRequestByBetId, competition.type) : null,
      others,
      absenteeCount,
      otherBets: otherBetsByMatch.get(match.id) ?? [],
    });
  }

  // EN DIRECT en tête, puis anti-chronologique (§5.2 SPEC_ECRAN_MES_PRONOS).
  // `matches` est déjà trié anti-chronologiquement (requête) ; tri stable, ne
  // fait que faire remonter les LIVE.
  rows.sort((a, b) => Number(b.liveState === "LIVE") - Number(a.liveState === "LIVE"));

  return { rows, hasMore };
}

// ============================================================================
// Onglet "Résultats"
// ============================================================================

export async function getPlayResults(params: {
  date?: string;
  seriesId?: string;
  limit?: number;
  leagueId?: string | null;
}): Promise<PlayResultsData | null> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Invité : résultats publics sans données personnelles (user = null).

  const competition = await getActiveCompetition(supabase);
  if (!competition) return null;

  const scopeResolved = await resolveLeagueScope(supabase, params.leagueId);
  const scope: LeagueScope | null = scopeResolved
    ? { id: scopeResolved.id, name: scopeResolved.name, memberUserIds: scopeResolved.memberUserIds }
    : null;

  const limit = params.limit ?? DEFAULT_RESULTS_LIMIT;

  const dateRange = params.date ? (() => {
    const { startIso, endIsoExclusive } = parisDayBoundsUtc(params.date!);
    return { gte: startIso, lt: endIsoExclusive };
  })() : undefined;

  const { availableDates, availableSeries } = await getAvailableFilters(supabase, competition.id);

  const { rows, hasMore } = await fetchLockedRowsFiltered(
    supabase,
    user?.id ?? null,
    competition,
    dateRange,
    params.seriesId ?? null,
    scope,
    limit
  );

  return {
    competitionId: competition.id,
    competitionType: competition.type,
    rows,
    hasMore,
    availableDates,
    availableSeries,
    scopeLeagueId: scope?.id ?? null,
    scopeLeagueName: scope?.name ?? null,
    xmasCombo: competition.type === "DAILY_MATCH" ? await getMyXmasCombo(supabase, competition.id, user?.id ?? null) : null,
  };
}

/** fetchLockedRows + filtre optionnel par série. */
async function fetchLockedRowsFiltered(
  supabase: SupabaseServerClient,
  userId: string | null,
  competition: CompetitionRow,
  dateRange: { gte: string; lt?: string } | undefined,
  seriesId: string | null,
  scope: LeagueScope | null,
  limit: number
): Promise<{ rows: LockedMatchRow[]; hasMore: boolean }> {
  return fetchLockedRows(supabase, userId, competition, { dateRange, seriesId: seriesId ?? undefined }, scope, limit);
}

/** Valeurs proposables par les filtres date/série (§4.2 SPEC_ECRAN_MES_PRONOS)
 *  — dérivées des matchs verrouillés (`scheduled_at <= now`, cf.
 *  fetchLockedRows) : le filtre ne doit proposer que des dates/séries qui
 *  peuvent réellement renvoyer un résultat ici. */
async function getAvailableFilters(
  supabase: SupabaseServerClient,
  competitionId: string
): Promise<{ availableDates: string[]; availableSeries: { id: string; label: string }[] }> {
  const { data: lockedData } = await supabase
    .from("matches")
    .select("series_id, scheduled_at")
    .eq("competition_id", competitionId)
    .not("scheduled_at", "is", null)
    .lte("scheduled_at", new Date().toISOString());

  const locked = (lockedData ?? []) as { series_id: string; scheduled_at: string }[];
  if (locked.length === 0) return { availableDates: [], availableSeries: [] };

  const dateKeys = new Set<string>();
  const latestMsBySeries = new Map<string, number>();
  for (const row of locked) {
    const ms = Date.parse(row.scheduled_at);
    dateKeys.add(parisDateKey(ms));
    const current = latestMsBySeries.get(row.series_id);
    if (current === undefined || ms > current) latestMsBySeries.set(row.series_id, ms);
  }

  const availableDates = [...dateKeys].sort((a, b) => (a < b ? 1 : -1));

  const seriesIds = [...latestMsBySeries.keys()];
  const [{ data: seriesData }, teamsData] = await Promise.all([
    supabase.from("series").select("id, round, team1_id, team2_id").in("id", seriesIds),
    getAllTeams(),
  ]);
  const abbrevById = new Map((teamsData as TeamRow[]).map((t) => [t.id, t.abbreviation]));
  const seriesById = new Map(((seriesData ?? []) as SeriesRow[]).map((s) => [s.id, s]));

  const availableSeries = seriesIds
    .sort((a, b) => (latestMsBySeries.get(b) ?? 0) - (latestMsBySeries.get(a) ?? 0))
    .map((id) => ({ id, label: seriesLabel(seriesById.get(id), abbrevById) }));

  return { availableDates, availableSeries };
}

// ============================================================================
// Quotas — ex-lib/queries/my-bets.ts (buildQuotas), seul reliquat encore
// nécessaire une fois getMyBets() lui-même sans appelant (§2.3 de la spec :
// /play/bets/page.tsx était son seul appelant, supprimé par la refonte).
// ============================================================================

type QuotaBetRow = { series_id: string; match_id: string | null; scope: "SERIES" | "MATCH"; status: BetStatusValue };
type QuotaMatchRow = { id: string; series_id: string; game_number: number; scheduled_at: string | null };

async function getQuotas(supabase: SupabaseServerClient, userId: string, competition: CompetitionRow): Promise<QuotaSummary[]> {
  const { data: betsData } = await supabase
    .from("bets")
    .select("series_id, match_id, scope, status")
    .eq("user_id", userId)
    .eq("competition_id", competition.id);
  const bets = (betsData ?? []) as QuotaBetRow[];
  const activeBets = bets.filter((b) => !RELEASED_BET_STATUSES.has(b.status));
  if (activeBets.length === 0) return [];

  // Match du jour : pas de quota à afficher (un pari par match, aucun pari série).
  if (competition.type === "DAILY_MATCH") return [];

  if (competition.type === "NBA_CUP") {
    const matchIds = [...new Set(activeBets.map((b) => b.match_id).filter((id): id is string => id !== null))];
    const { data: matchesData } =
      matchIds.length > 0
        ? await supabase.from("matches").select("id, series_id, game_number, scheduled_at").in("id", matchIds)
        : { data: [] as QuotaMatchRow[] };
    const matchById = new Map(((matchesData ?? []) as QuotaMatchRow[]).map((m) => [m.id, m]));
    return matchIds.map((matchId) => {
      const m = matchById.get(matchId);
      return {
        kind: "NBA_CUP" as const,
        matchId,
        matchLabel: m ? matchLabel(m.game_number, m.scheduled_at) : "—",
        matchSlotUsed: true,
      };
    });
  }

  const seriesIds = [...new Set(activeBets.map((b) => b.series_id))];
  const [{ data: seriesData }, teamsData] = await Promise.all([
    supabase.from("series").select("id, round, team1_id, team2_id").in("id", seriesIds),
    getAllTeams(),
  ]);
  const abbrevById = new Map((teamsData as TeamRow[]).map((t) => [t.id, t.abbreviation]));
  const seriesById = new Map(((seriesData ?? []) as SeriesRow[]).map((s) => [s.id, s]));

  return seriesIds.map((seriesId) => {
    const s = seriesById.get(seriesId);
    const seriesBets = activeBets.filter((b) => b.series_id === seriesId);
    return {
      kind: "PLAYOFFS" as const,
      seriesId,
      seriesLabel: seriesLabel(s, abbrevById),
      seriesSlotUsed: seriesBets.some((b) => b.scope === "SERIES"),
      matchSlotsUsed: seriesBets.filter((b) => b.scope === "MATCH").length,
    };
  });
}

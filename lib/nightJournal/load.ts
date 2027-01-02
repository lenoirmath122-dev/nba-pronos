import { COMPETITION_BONUS_LABELS } from "@/lib/history/bonusLabels";
import "server-only";
import { isPlayedPrediction } from "@/lib/play/playedPrediction";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NOT_IN_MATCH_RESOLUTION_REASON } from "@/lib/ai/resolveNotInMatchBets";
import { resolveNbaGameId } from "@/lib/ai/resolveBetsShared";
import { loadUpcomingMatches } from "@/lib/recaps/load";
import { pastDailyPeriod } from "@/lib/recaps/period";
import { getAllTeams } from "@/lib/queries/teams";
import { isBigNight } from "./select";
import type { EditorialMemory, EditorialMemoryEntry, JournalEditionContent, PersonalEdition } from "./content";
import type {
  Categorie,
  ComboDetail,
  EditionMemory,
  NightBet,
  NightCompetitionBonus,
  NightInput,
  NightMatch,
  NightMatchStats,
  NightPlayer,
  NightPrediction,
  NightTeam,
  StandingRow,
} from "./types";

// Journal de la nuit, Lot 1c : lecture de la base → NightInput (entrée pure de
// la couche faits, Lot 1a) et mémoire éditoriale des 7 dernières éditions.
// Fenêtre = pastDailyPeriod(recapDate) : de la veille 10h au jour 10h (Paris).
// Lecture en service_role (cron) : AUCUNE écriture ici.

type Client = SupabaseClient;
type TeamRow = { id: string; name: string; abbreviation: string };

export type LoadCompetition = { id: string; name: string; themeKey: string };

export type LoadDeps = {
  getTeams?: () => Promise<TeamRow[]>;
  /** Prochain match (défaut : loadUpcomingMatches du récap, qui masque les matchs du jour non publiés). */
  loadUpcoming?: typeof loadUpcomingMatches;
};

const MEMORY_EDITIONS = 7;

function fail(context: string, error: { message: string } | null): void {
  if (error) throw new Error(`Journal de la nuit, ${context} : ${error.message}`);
}

/** `competition_bonuses.detail` (JSON libre) : null si la forme n'est pas celle du combo. */
function comboDetail(raw: unknown): ComboDetail | null {
  const d = (raw ?? {}) as { basePoints?: unknown; goodWinners?: unknown; multiplier?: unknown };
  if (typeof d.basePoints !== "number" || typeof d.goodWinners !== "number" || typeof d.multiplier !== "number") return null;
  return { pointsDesPronos: d.basePoints, bonsVainqueurs: d.goodWinners, multiplicateur: d.multiplier };
}

const asTeam = (t: TeamRow | undefined): NightTeam => ({ abbr: t?.abbreviation ?? "?", name: t?.name ?? "?" });

/** Dernier snapshot du classement STRICTEMENT antérieur à `before` (comme le récap). */
async function loadBaselineRows(supabase: Client, competitionId: string, before: string) {
  const { data: latest, error } = await supabase
    .from("leaderboard_snapshots")
    .select("snapshot_date")
    .eq("competition_id", competitionId)
    .lt("snapshot_date", before)
    .order("snapshot_date", { ascending: false })
    .limit(1)
    .maybeSingle<{ snapshot_date: string }>();
  fail("lecture du dernier snapshot", error);
  if (!latest) return { rows: [] as SnapshotRow[], frozenAt: null };
  const { data, error: rowsError } = await supabase
    .from("leaderboard_snapshots")
    .select("user_id, total_points, correct_match_winners, exact_margins, created_at")
    .eq("competition_id", competitionId)
    .eq("snapshot_date", latest.snapshot_date);
  fail("lecture du snapshot", rowsError);
  const rows = (data ?? []) as (SnapshotRow & { created_at: string | null })[];
  return { rows: rows as SnapshotRow[], frozenAt: rows[0]?.created_at ?? null };
}

/**
 * Points des paris des nuits PRÉCÉDENTES résolus après le figement du snapshot
 * (import des feuilles de match en retard). Le snapshot n'est jamais réécrit :
 * sans ce rattrapage, ces points seraient attribués à la nuit en cours et
 * bloqueraient l'édition (`ecart_total`, 02/01/2027).
 */
async function loadLateBetPoints(supabase: Client, competitionId: string, frozenAt: string, windowStart: string): Promise<Map<string, number>> {
  const late = new Map<string, number>();
  const { data, error } = await supabase
    .from("bets")
    .select("user_id, match_id, points_awarded")
    .eq("competition_id", competitionId)
    .in("status", ["WON", "LOST"])
    .gt("resolved_at", frozenAt);
  fail("lecture des bonus résolus en retard", error);
  const bets = ((data ?? []) as { user_id: string; match_id: string | null; points_awarded: number | null }[]).filter((b) => b.match_id && b.points_awarded);
  if (!bets.length) return late;
  const { data: matches, error: matchesError } = await supabase
    .from("matches")
    .select("id")
    .in("id", [...new Set(bets.map((b) => b.match_id!))])
    .lt("scheduled_at", windowStart);
  fail("lecture des matchs des bonus résolus en retard", matchesError);
  const previous = new Set(((matches ?? []) as { id: string }[]).map((m) => m.id));
  for (const b of bets) {
    if (previous.has(b.match_id!)) late.set(b.user_id, (late.get(b.user_id) ?? 0) + b.points_awarded!);
  }
  return late;
}

type SnapshotRow = { user_id: string; total_points: number; correct_match_winners: number | null; exact_margins: number | null };
type ScoreRow = SnapshotRow & { bracket_points: number | null };

export type LoadedNight = { input: NightInput; competition: LoadCompetition };

const LEADERS_PER_TEAM = 3;

/** Meilleurs joueurs de chaque équipe d'après la feuille de match (null : pas encore arrivée). */
export async function loadMatchStats(supabase: Client, matchId: string): Promise<NightMatchStats | null> {
  const gameId = await resolveNbaGameId(supabase as Parameters<typeof resolveNbaGameId>[0], matchId);
  if (!gameId) return null;
  const [boxRes, gameRes] = await Promise.all([
    supabase.from("stats_box_scores").select("player_id, team_id, pts, reb, ast, stl, blk, fg3m, fgm, fga").eq("game_id", gameId),
    supabase.from("stats_matchs").select("had_buzzer_beater, last_basket_player_id").eq("game_id", gameId).maybeSingle<{ had_buzzer_beater: boolean | null; last_basket_player_id: number | null }>(),
  ]);
  fail("lecture des feuilles de match", boxRes.error);
  type Box = Record<"player_id" | "team_id", number> & Record<"pts" | "reb" | "ast" | "stl" | "blk" | "fg3m" | "fgm" | "fga", number | null>;
  const box = (boxRes.data ?? []) as Box[];
  if (!box.length) return null;
  const v = (n: number | null) => n ?? 0;
  const impact = (b: Box) => v(b.pts) + v(b.reb) + v(b.ast) + 2 * (v(b.stl) + v(b.blk));
  const leaders = [...new Set(box.map((b) => b.team_id))].flatMap((team) =>
    box.filter((b) => b.team_id === team).sort((a, b) => impact(b) - impact(a)).slice(0, LEADERS_PER_TEAM),
  );
  const lastId = gameRes.data?.last_basket_player_id ?? null;
  const lastRow = box.find((b) => b.player_id === lastId);
  const [namesRes, teamsRes] = await Promise.all([
    supabase.from("stats_joueurs").select("player_id, first_name, family_name").in("player_id", [...new Set([...leaders.map((b) => b.player_id), ...(lastRow ? [lastRow.player_id] : [])])]),
    supabase.from("stats_equipes").select("team_id, tricode").in("team_id", [...new Set(box.map((b) => b.team_id))]),
  ]);
  fail("lecture des noms NBA", namesRes.error ?? teamsRes.error);
  const names = new Map(((namesRes.data ?? []) as { player_id: number; first_name: string | null; family_name: string }[]).map((p) => [p.player_id, [p.first_name, p.family_name].filter(Boolean).join(" ")]));
  const abbr = new Map(((teamsRes.data ?? []) as { team_id: number; tricode: string }[]).map((t) => [t.team_id, t.tricode]));
  return {
    meilleurs: leaders
      .filter((b) => names.has(b.player_id) && abbr.has(b.team_id))
      .map((b) => ({
        joueur: names.get(b.player_id)!,
        equipe: abbr.get(b.team_id)!,
        points: v(b.pts),
        rebonds: v(b.reb),
        passes: v(b.ast),
        interceptions: v(b.stl),
        contres: v(b.blk),
        troisPoints: v(b.fg3m),
        tirs: `${v(b.fgm)} sur ${v(b.fga)}`,
      })),
    dernierPanier: lastRow && names.has(lastRow.player_id) && abbr.has(lastRow.team_id) ? { joueur: names.get(lastRow.player_id)!, equipe: abbr.get(lastRow.team_id)! } : null,
    buzzerBeater: gameRes.data?.had_buzzer_beater === true,
  };
}

/** Construit le NightInput d'une nuit (matchs de la fenêtre, pronos hors brouillons, bonus, classements avant/après). */
export async function loadNightInput(
  supabase: Client,
  args: { competition: LoadCompetition; recapDate: string; nowMs: number; existingEditionForDate?: boolean },
  deps: LoadDeps = {},
): Promise<LoadedNight> {
  const { competition, recapDate } = args;
  const period = pastDailyPeriod(recapDate);
  const teams = await (deps.getTeams ?? (() => getAllTeams()))();
  const teamById = new Map(teams.map((t) => [t.id, t]));

  const { data: matchesData, error: matchesError } = await supabase
    .from("matches")
    .select("id, status, home_team_id, away_team_id, home_score, away_score, went_to_ot, quarter_scores, scheduled_at")
    .eq("competition_id", competition.id)
    .in("status", ["SCHEDULED", "IN_PROGRESS", "FINISHED"])
    .gte("scheduled_at", period.startIso)
    .lt("scheduled_at", period.endIso)
    .order("scheduled_at", { ascending: true });
  fail("lecture des matchs", matchesError);
  type MatchRow = {
    id: string;
    status: string;
    home_team_id: string | null;
    away_team_id: string | null;
    home_score: number | null;
    away_score: number | null;
    went_to_ot: boolean | null;
    quarter_scores: { homeTeam: number[]; awayTeam: number[] } | null;
  };
  const matchRows = (matchesData ?? []) as MatchRow[];
  const matches: NightMatch[] = matchRows.map((m) => ({
    id: m.id,
    status: m.status,
    home: asTeam(m.home_team_id ? teamById.get(m.home_team_id) : undefined),
    away: asTeam(m.away_team_id ? teamById.get(m.away_team_id) : undefined),
    homeScore: m.home_score,
    awayScore: m.away_score,
    wentToOt: m.went_to_ot === true,
    quarterScores: m.quarter_scores ? { home: m.quarter_scores.homeTeam ?? [], away: m.quarter_scores.awayTeam ?? [] } : null,
  }));
  // Grande nuit : vraies feuilles de match NBA. Un échec ici n'empêche jamais l'édition.
  if (isBigNight(matches.length)) {
    await Promise.all(
      matches.map(async (m) => {
        m.stats = await loadMatchStats(supabase, m.id).catch(() => null);
      }),
    );
  }
  const matchIds = matchRows.map((m) => m.id);

  const empty = <T,>() => Promise.resolve({ data: [] as T[], error: null });
  const [predsRes, betsRes, bonusRes, scoresRes, baseline, upcoming] = await Promise.all([
    matchIds.length
      ? supabase
          .from("match_predictions")
          .select("user_id, match_id, status, predicted_winner_team_id, predicted_margin, is_winner_correct, margin_diff, winner_points, margin_bonus_points, points_awarded, scored_at, is_admin_corrected")
          .in("match_id", matchIds)
      : empty(),
    matchIds.length
      ? supabase
          .from("bets")
          .select("user_id, match_id, description, status, validated_difficulty, calculated_proba, points_awarded, resolution_reason, is_admin_corrected")
          .eq("competition_id", competition.id)
          .in("match_id", matchIds)
          .in("status", ["WON", "LOST", "VALIDATED"])
      : empty(),
    supabase
      .from("competition_bonuses")
      .select("user_id, kind, points, detail, created_at")
      .eq("competition_id", competition.id)
      .gte("created_at", period.startIso)
      .lt("created_at", period.endIso),
    supabase
      .from("user_scores")
      .select("user_id, total_points, correct_match_winners, exact_margins, bracket_points")
      .eq("competition_id", competition.id),
    loadBaselineRows(supabase, competition.id, period.baselineBefore),
    (deps.loadUpcoming ?? loadUpcomingMatches)(supabase, competition.id, args.nowMs),
  ]);
  fail("lecture des pronos", predsRes.error);
  fail("lecture des bonus", betsRes.error);
  fail("lecture des bonus de compétition", bonusRes.error);
  fail("lecture du classement", scoresRes.error);

  const teamAbbr = (id: string | null) => (id ? (teamById.get(id)?.abbreviation ?? "?") : "?");
  const predictions: NightPrediction[] = (
    (predsRes.data ?? []) as {
      user_id: string;
      match_id: string;
      status: string;
      predicted_winner_team_id: string | null;
      predicted_margin: number | null;
      is_winner_correct: boolean | null;
      margin_diff: number | null;
      winner_points: number | null;
      margin_bonus_points: number | null;
      points_awarded: number | null;
      scored_at: string | null;
      is_admin_corrected: boolean;
    }[]
  )
    // Un prono complet jamais validé compte quand même (lib/scoring/recompute.ts) :
    // figé au coup d'envoi, il est lu comme LOCKED. Un brouillon incomplet est ignoré.
    .filter(isPlayedPrediction)
    .map((p) => ({
      playerId: p.user_id,
      matchId: p.match_id,
      status: p.status === "DRAFT" ? "LOCKED" : p.status,
      predictedWinner: teamAbbr(p.predicted_winner_team_id),
      predictedMargin: p.predicted_margin,
      scored: p.scored_at != null,
      isWinnerCorrect: p.is_winner_correct,
      marginDiff: p.margin_diff,
      winnerPoints: p.winner_points,
      marginBonusPoints: p.margin_bonus_points,
      pointsAwarded: p.points_awarded,
      adminCorrected: p.is_admin_corrected === true,
    }));

  const bets: NightBet[] = (
    (betsRes.data ?? []) as {
      user_id: string;
      match_id: string | null;
      description: string;
      status: string;
      validated_difficulty: number | null;
      calculated_proba: number | null;
      points_awarded: number | null;
      resolution_reason: string | null;
      is_admin_corrected: boolean;
    }[]
  ).map((b) => ({
    playerId: b.user_id,
    matchId: b.match_id,
    description: b.description,
    status: b.status,
    difficulty: b.validated_difficulty,
    proba: b.calculated_proba,
    pointsAwarded: b.points_awarded,
    resolutionReason: b.resolution_reason,
    adminCorrected: b.is_admin_corrected === true,
    subjectInMatch: subjectInMatch(b.status, b.resolution_reason),
  }));

  const competitionBonuses: NightCompetitionBonus[] = ((bonusRes.data ?? []) as { user_id: string; kind: string; points: number; detail?: unknown }[]).map((b) => {
    const detail = comboDetail(b.detail);
    return { playerId: b.user_id, label: COMPETITION_BONUS_LABELS[b.kind] ?? b.kind, pointsAwarded: b.points, ...(detail ? { detail } : {}) };
  });

  // Classements : départage identique à l'appli (total, bons vainqueurs, écarts
  // exacts, bracket). Le snapshot ne stocke pas le bracket : on reprend celui
  // d'aujourd'hui (il ne bouge pas pendant une nuit de matchs).
  const scoreRows = (scoresRes.data ?? []) as ScoreRow[];
  const bracketOf = new Map(scoreRows.map((r) => [r.user_id, r.bracket_points ?? 0]));
  const standingsAfter: StandingRow[] = scoreRows.map((r) => ({
    playerId: r.user_id,
    total: r.total_points,
    correctMatchWinners: r.correct_match_winners ?? 0,
    exactMargins: r.exact_margins ?? 0,
    bracketPoints: r.bracket_points ?? 0,
  }));
  const before = new Map<string, StandingRow>(
    baseline.rows.map((r) => [
      r.user_id,
      { playerId: r.user_id, total: r.total_points, correctMatchWinners: r.correct_match_winners ?? 0, exactMargins: r.exact_margins ?? 0, bracketPoints: bracketOf.get(r.user_id) ?? 0 },
    ]),
  );
  // Un joueur absent du snapshot (arrivé dans la nuit) partait de zéro.
  for (const r of standingsAfter) {
    if (!before.has(r.playerId)) before.set(r.playerId, { playerId: r.playerId, total: 0, correctMatchWinners: 0, exactMargins: 0, bracketPoints: r.bracketPoints });
  }
  if (baseline.frozenAt) {
    const late = await loadLateBetPoints(supabase, competition.id, baseline.frozenAt, period.startIso);
    for (const [userId, points] of late) {
      const row = before.get(userId);
      if (row) row.total += points;
    }
  }
  const standingsBefore = [...before.values()];

  const playerIds = [
    ...new Set([
      ...standingsAfter.map((r) => r.playerId),
      ...predictions.map((p) => p.playerId),
      ...bets.map((b) => b.playerId),
      ...competitionBonuses.map((b) => b.playerId),
    ]),
  ];
  let players: NightPlayer[] = [];
  if (playerIds.length) {
    const { data, error } = await supabase.from("users").select("id, pseudo, status, is_test, popup_mentions_opt_out").in("id", playerIds);
    fail("lecture des joueurs", error);
    players = ((data ?? []) as { id: string; pseudo: string; status: string; is_test: boolean | null; popup_mentions_opt_out: boolean | null }[]).map((u) => ({
      id: u.id,
      label: u.pseudo,
      isTest: u.is_test === true,
      status: u.status,
      popupMentionsOptOut: u.popup_mentions_opt_out === true,
    }));
  }

  const next = upcoming.matches[0];
  const nextMatch: NightInput["nextMatch"] =
    next && next.homeTeamId && next.awayTeamId
      ? { scheduledAt: next.scheduledAt, home: asTeam(teamById.get(next.homeTeamId)), away: asTeam(teamById.get(next.awayTeamId)) }
      : null;

  return {
    competition,
    input: {
      nightId: `${competition.themeKey}-${recapDate}`,
      competition: { label: competition.name, theme: competition.themeKey },
      recapDate,
      matches,
      players,
      predictions,
      bets,
      competitionBonuses,
      standingsBefore,
      standingsAfter,
      nextMatch,
      existingEditionForDate: args.existingEditionForDate ?? false,
    },
  };
}

/**
 * Le joueur visé par un pari était-il dans le match ? Seule certitude en base :
 * la résolution automatique « absent de la feuille » (NOT_IN_MATCH_RESOLUTION_REASON)
 * → false. Pari tranché autrement → true. En attente → inconnu (null).
 * Alimente l'avertissement `bonus_joueur_absent` (non bloquant).
 */
export function subjectInMatch(status: string, resolutionReason: string | null): boolean | null {
  if (resolutionReason === NOT_IN_MATCH_RESOLUTION_REASON) return false;
  return status === "WON" || status === "LOST" ? true : null;
}

// ── Mémoire éditoriale ───────────────────────────────────────────────────────

export type LoadedMemory = {
  /** Pour la sélection des rubriques (la plus récente d'abord). */
  selection: EditionMemory[];
  /** Pour le rédacteur (la plus récente en dernier). */
  editorial: EditorialMemory;
};

/** Les 7 dernières éditions PUBLIÉES (ou expirées) avant `recapDate`. */
export async function loadEditorialMemory(supabase: Client, competitionId: string, recapDate: string): Promise<LoadedMemory> {
  const { data, error } = await supabase
    .from("night_journal_editions")
    .select("id, recap_date, content")
    .eq("competition_id", competitionId)
    .in("status", ["PUBLISHED", "EXPIRED"])
    .lt("recap_date", recapDate)
    .order("recap_date", { ascending: false })
    .limit(MEMORY_EDITIONS);
  fail("lecture de la mémoire", error);
  const rows = (data ?? []) as { id: string; recap_date: string; content: JournalEditionContent | null }[];
  const usable = rows.filter((r) => r.content?.league);
  const titles = new Map<string, string[]>();
  if (usable.length) {
    const { data: perso, error: persoError } = await supabase
      .from("night_journal_user_editions")
      .select("edition_id, content")
      .in("edition_id", usable.map((r) => r.id));
    fail("lecture de la mémoire (Ma nuit)", persoError);
    for (const p of (perso ?? []) as { edition_id: string; content: PersonalEdition }[]) {
      const titre = p.content?.editorial?.titre;
      if (titre) titles.set(p.edition_id, [...(titles.get(p.edition_id) ?? []), titre]);
    }
  }
  const entries: EditorialMemoryEntry[] = usable.map((r) => {
    const sections = r.content!.league.sections.filter((s) => !s.hidden);
    return {
      recapDate: r.recap_date,
      titre: r.content!.league.titre,
      chutes: [...sections.map((s) => s.chute), r.content!.league.bilan.texte].filter(Boolean),
      categories: sections.map((s) => s.categorie as Categorie),
      featuredUserIds: [...new Set(sections.flatMap((s) => s.featuredUserIds))],
      titresPerso: titles.get(r.id) ?? [],
    };
  });
  return {
    selection: entries.map((e) => ({ categories: e.categories, featured: e.featuredUserIds })),
    editorial: [...entries].reverse(),
  };
}

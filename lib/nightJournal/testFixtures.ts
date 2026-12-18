import nights from "./fixtures/nights.json";
import type { NightInput } from "./types";

// Adaptateur des nuits réelles anonymisées du banc d'essai
// (Cadrage/Fonctionnel/journal_nuit/essai_v1/fixtures.json) vers NightInput.
// Réservé aux tests.

/* eslint-disable @typescript-eslint/no-explicit-any */
export function fixtureNight(nightId: string): NightInput {
  const n = (nights as any[]).find((x) => x.night_id === nightId);
  if (!n) throw new Error(`fixture inconnue : ${nightId}`);
  return {
    nightId: n.night_id,
    competition: { label: n.competition.label, theme: n.competition.theme },
    recapDate: n.recap_date,
    matches: n.matches.map((m: any) => ({
      id: m.ref,
      status: m.status,
      home: m.home,
      away: m.away,
      homeScore: m.home_score,
      awayScore: m.away_score,
      wentToOt: m.went_to_ot,
      quarterScores: m.quarter_scores ? { home: m.quarter_scores.homeTeam, away: m.quarter_scores.awayTeam } : null,
    })),
    players: n.players.map((p: any) => ({ id: p.code, label: p.code, isTest: !!p.excluded, status: "ACTIVE", popupMentionsOptOut: !!p.no_mention })),
    predictions: n.predictions.map((p: any) => ({
      playerId: p.player,
      matchId: p.match,
      status: p.status,
      predictedWinner: p.predicted_winner,
      predictedMargin: p.predicted_margin,
      scored: p.scored,
      isWinnerCorrect: p.is_winner_correct,
      marginDiff: p.margin_diff,
      winnerPoints: p.winner_points,
      marginBonusPoints: p.margin_bonus_points,
      pointsAwarded: p.points_awarded,
      adminCorrected: p.admin_corrected,
    })),
    bets: n.bets.map((b: any) => ({
      playerId: b.player,
      matchId: b.match,
      description: b.description,
      status: b.status,
      difficulty: b.difficulty,
      proba: b.proba,
      pointsAwarded: b.points_awarded,
      resolutionReason: b.resolution_reason,
      adminCorrected: b.admin_corrected,
    })),
    standingsBefore: n.standings_before.map((r: any) => ({ playerId: r.player, total: r.total })),
    standingsAfter: n.standings_after.map((r: any) => ({ playerId: r.player, total: r.total })),
    nextMatch: n.next_match ? { scheduledAt: n.next_match.scheduled_at, home: n.next_match.home, away: n.next_match.away } : null,
  };
}

// --- Constructeurs de nuits synthétiques -----------------------------------

import type { NightBet, NightMatch, NightPlayer, NightPrediction } from "./types";

export const team = (abbr: string) => ({ abbr, name: abbr });

export function match(id = "m1", over: Partial<NightMatch> = {}): NightMatch {
  return { id, status: "FINISHED", home: team("BOS"), away: team("NYK"), homeScore: 112, awayScore: 104, wentToOt: false, quarterScores: null, ...over };
}

export function player(id: string, over: Partial<NightPlayer> = {}): NightPlayer {
  return { id, label: id, isTest: false, status: "ACTIVE", popupMentionsOptOut: false, ...over };
}

/** Prono BOS (bon vainqueur, 3 points) par défaut. */
export function pred(playerId: string, over: Partial<NightPrediction> = {}): NightPrediction {
  return {
    playerId, matchId: "m1", status: "VALIDATED", predictedWinner: "BOS", predictedMargin: 5, scored: true,
    isWinnerCorrect: true, marginDiff: 3, winnerPoints: 3, marginBonusPoints: 0, pointsAwarded: 3, adminCorrected: false, ...over,
  };
}

export function bet(playerId: string, over: Partial<NightBet> = {}): NightBet {
  return {
    playerId, matchId: "m1", description: "Tatum marque au moins 25 points", status: "WON", difficulty: 3, proba: 0.5,
    pointsAwarded: 9, resolutionReason: "Tatum a marqué 31 points.", adminCorrected: false, ...over,
  };
}

export function night(over: Partial<NightInput> = {}): NightInput {
  return {
    nightId: "test", competition: { label: "Test Cup", theme: "default" }, recapDate: "2026-12-18",
    matches: [match()], players: [], predictions: [], bets: [], standingsBefore: [], standingsAfter: [],
    nextMatch: { scheduledAt: "2026-12-19T01:00:00Z", home: team("LAL"), away: team("MIN") }, ...over,
  };
}

/** Totaux avant (par id) + points de la nuit → standings cohérents. */
export function standings(before: Record<string, number>, gain: Record<string, number>) {
  return {
    standingsBefore: Object.entries(before).map(([playerId, total]) => ({ playerId, total })),
    standingsAfter: Object.entries(before).map(([playerId, total]) => ({ playerId, total: total + (gain[playerId] ?? 0) })),
  };
}

// Base simulée d'une nuit (18/12/2026) pour les tests du Lot 1c. Réservé aux tests.
import { NOT_IN_MATCH_RESOLUTION_REASON } from "@/lib/ai/resolveNotInMatchBets";
import type { FakeDb } from "./fakeSupabase";

export const COMP = "c0000000-0000-4000-8000-000000000001";
export const U1 = "a0000000-0000-4000-8000-000000000001";
export const U2 = "a0000000-0000-4000-8000-000000000002";
export const U3 = "a0000000-0000-4000-8000-000000000003";
export const U_TEST = "a0000000-0000-4000-8000-000000000009";
export const RECAP_DATE = "2026-12-18";
/** Un instant après 10h Paris le 18/12/2026 (hiver : UTC+1). */
export const NOW_MS = Date.parse("2026-12-18T10:30:00.000Z");

export const TEAMS = [
  { id: "BOS", name: "Celtics", abbreviation: "BOS" },
  { id: "NYK", name: "Knicks", abbreviation: "NYK" },
  { id: "LAL", name: "Lakers", abbreviation: "LAL" },
  { id: "GSW", name: "Warriors", abbreviation: "GSW" },
];

const pred = (user: string, match: string, winner: string, margin: number, ok: boolean, wp: number, mp: number) => ({
  user_id: user,
  match_id: match,
  status: "LOCKED",
  predicted_winner_team_id: winner,
  predicted_margin: margin,
  is_winner_correct: ok,
  margin_diff: ok ? Math.abs(margin - 8) : null,
  winner_points: wp,
  margin_bonus_points: mp,
  points_awarded: wp + mp,
  scored_at: "2026-12-18T05:00:00.000Z",
  is_admin_corrected: false,
});

/**
 * Nuit : BOS 112–104 NYK (écart 8) et LAL 100–110 GSW. Points de la nuit :
 * U1 13 (8 + 5), U2 15 (5 + bonus 10), U3 5. Snapshot de la veille : 20 chacun.
 */
export function nightDb(over: Partial<{ nightJournal: boolean; settings: unknown }> = {}): FakeDb {
  return {
    competitions: [
      { id: COMP, name: "Christmas Cup", type: "DAILY_MATCH", status: "ACTIVE", theme_key: "christmas", night_journal: over.nightJournal ?? true, night_journal_settings: over.settings ?? {} },
    ],
    matches: [
      { id: "m1", competition_id: COMP, status: "FINISHED", home_team_id: "BOS", away_team_id: "NYK", home_score: 112, away_score: 104, went_to_ot: false, quarter_scores: null, scheduled_at: "2026-12-18T01:00:00.000Z" },
      { id: "m2", competition_id: COMP, status: "FINISHED", home_team_id: "LAL", away_team_id: "GSW", home_score: 100, away_score: 110, went_to_ot: false, quarter_scores: { homeTeam: [25, 25, 25, 25], awayTeam: [30, 30, 25, 25] }, scheduled_at: "2026-12-18T03:30:00.000Z" },
      // Hors fenêtre : la veille, et le soir même (après 9h).
      { id: "m0", competition_id: COMP, status: "FINISHED", home_team_id: "BOS", away_team_id: "LAL", home_score: 90, away_score: 80, went_to_ot: false, quarter_scores: null, scheduled_at: "2026-12-17T01:00:00.000Z" },
    ],
    teams: TEAMS,
    users: [
      { id: U1, pseudo: "Anna", status: "ACTIVE", is_test: false, popup_mentions_opt_out: false },
      { id: U2, pseudo: "Bastien", status: "ACTIVE", is_test: false, popup_mentions_opt_out: false },
      { id: U3, pseudo: "Camille", status: "ACTIVE", is_test: false, popup_mentions_opt_out: true },
      { id: U_TEST, pseudo: "demo", status: "ACTIVE", is_test: true, popup_mentions_opt_out: false },
    ],
    match_predictions: [
      pred(U1, "m1", "BOS", 8, true, 5, 3),
      pred(U1, "m2", "GSW", 5, true, 5, 0),
      pred(U2, "m1", "NYK", 4, false, 0, 0),
      pred(U2, "m2", "GSW", 10, true, 5, 0),
      pred(U3, "m1", "BOS", 3, true, 5, 0),
      { ...pred(U3, "m2", "LAL", 2, false, 0, 0), status: "DRAFT", predicted_margin: null },
    ],
    bets: [
      { user_id: U2, match_id: "m1", competition_id: COMP, description: "Tatum 30 points", status: "WON", validated_difficulty: 2, calculated_proba: 0.4, points_awarded: 10, resolution_reason: "Tatum : 31 points", is_admin_corrected: false },
      { user_id: U3, match_id: "m2", competition_id: COMP, description: "LeBron 25 points", status: "LOST", validated_difficulty: 2, calculated_proba: 0.3, points_awarded: 0, resolution_reason: NOT_IN_MATCH_RESOLUTION_REASON, is_admin_corrected: false },
      { user_id: U1, match_id: "m1", competition_id: COMP, description: "brouillon", status: "DRAFT", validated_difficulty: null, calculated_proba: null, points_awarded: null, resolution_reason: null, is_admin_corrected: false },
    ],
    competition_bonuses: [],
    user_scores: [
      { competition_id: COMP, user_id: U1, total_points: 33, correct_match_winners: 5, exact_margins: 1, bracket_points: 0 },
      { competition_id: COMP, user_id: U2, total_points: 35, correct_match_winners: 4, exact_margins: 0, bracket_points: 0 },
      { competition_id: COMP, user_id: U3, total_points: 25, correct_match_winners: 3, exact_margins: 0, bracket_points: 0 },
    ],
    leaderboard_snapshots: [
      { competition_id: COMP, snapshot_date: "2026-12-17", user_id: U1, total_points: 20, correct_match_winners: 3, exact_margins: 0 },
      { competition_id: COMP, snapshot_date: "2026-12-17", user_id: U2, total_points: 20, correct_match_winners: 2, exact_margins: 0 },
      { competition_id: COMP, snapshot_date: "2026-12-17", user_id: U3, total_points: 20, correct_match_winners: 1, exact_margins: 0 },
      // Plus ancien : ne doit jamais servir de référence.
      { competition_id: COMP, snapshot_date: "2026-12-16", user_id: U1, total_points: 5, correct_match_winners: 0, exact_margins: 0 },
    ],
    series: [],
    night_journal_editions: [],
    night_journal_user_editions: [],
  };
}

/** Prochain match : évite loadUpcomingMatches (séries, daily publié) dans les tests. */
export const upcomingStub = async () => ({
  matches: [{ id: "m9", scheduledAt: "2026-12-19T00:30:00.000Z", homeTeamId: "NYK", awayTeamId: "LAL", isDaily: true }],
  predictedByUser: new Map<string, Set<string>>(),
});

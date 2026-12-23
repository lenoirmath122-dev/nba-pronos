import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";
import { addDays, isoWeekday, recapBoundaryIso } from "@/lib/recaps/period";
import { boxScorePath, type BoxScoreSheet } from "@/lib/boxScores/schema";
import { formatActualStatReason } from "@/lib/ai/resolveBetsShared";
import { probaToDifficulty } from "@/lib/ai/difficultyTiers";
import { currentWeekEndDate } from "@/lib/weeklyTheme/week";
import {
  BET_DIFFICULTY_POINTS,
  deriveSeriesOutcome,
  scoreBracketPick,
  scoreMatchPrediction,
  type OfficialMatch,
  type PlayoffRoundValue,
  type SeriesFormatValue,
  type SeriesOutcome,
} from "@/lib/scoring/engine";
import { assignRanks } from "@/lib/scoring/ranking";
import { evaluateBet, type SimPlayer } from "@/lib/testEnv/simulateBetRules";
import { ADMIN, ADMIN_THREAD, GENERAL_CHAT, LEAGUE_CHAT, LEAGUES, PLAYERS, THOMAS, type ChatLine } from "./content";

// Construit TOUT le jeu de données en mémoire, de façon déterministe : même
// jour de réinitialisation = mêmes lignes, au caractère près. Aucune écriture ici.

type Row = Record<string, unknown>;
type NbaPlayer = {
  player_id: number; first_name: string; family_name: string; tricode: string; minutes_avg: number;
  pts_avg: number; reb_avg: number; ast_avg: number; stl_avg: number; blk_avg: number; tov_avg: number; fg3m_avg: number;
};
export type NbaStats = {
  season: string;
  equipes: { team_id: number; tricode: string; city: string; name: string }[];
  form: Row[];
  players: (NbaPlayer & Row)[];
};
export type TeamRow = { id: string; name: string; abbreviation: string; conference: "EAST" | "WEST"; created_at: string };

const EAST = "ATL BKN BOS CHA CHI CLE DET IND MIA MIL NYK ORL PHI TOR WAS".split(" ");

/** Les 30 équipes NBA, mêmes noms et sigles qu'en production. */
export function buildTeams(stats: NbaStats): TeamRow[] {
  return stats.equipes.map((e) => ({
    id: uid(`equipe:${e.tricode}`), name: e.tricode === "LAC" ? "LA Clippers" : `${e.city} ${e.name}`, abbreviation: e.tricode,
    conference: EAST.includes(e.tricode) ? "EAST" : "WEST", created_at: "2026-01-01T00:00:00.000Z",
  }));
}

export const loadNbaStats = (): NbaStats =>
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixtures/nba-stats.json"), "utf8"));

/** Identifiant stable, dérivé d'un libellé. */
export function uid(label: string): string {
  const h = createHash("sha256").update(`panier-ballon-test:${label}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
/** Tirage stable dans [0, 1[, dérivé d'un libellé. */
export function draw(label: string): number {
  return createHash("sha256").update(`tirage:${label}`).digest().readUInt32BE(0) / 2 ** 32;
}
const between = (label: string, min: number, max: number) => min + Math.floor(draw(label) * (max - min + 1));

// ── Calendrier ───────────────────────────────────────────────────────────
type SeriesPlan = {
  key: string; round: PlayoffRoundValue; conference: "EAST" | "WEST" | null; slot: number;
  teams: [string, string] | null; next: [string, 1 | 2] | null;
  /** Vainqueur de chaque match déjà joué (1 ou 2). */
  results: string;
  /** Nuit (relative au jour J) de chaque match joué. */
  nights: number[];
};
const every2 = (start: number, n: number) => Array.from({ length: n }, (_, i) => start + 2 * i);
const SERIES: SeriesPlan[] = [
  { key: "E1", round: "ROUND_1", conference: "EAST", slot: 1, teams: ["BOS", "MIA"], next: ["E5", 1], results: "11211", nights: every2(-22, 5) },
  { key: "E2", round: "ROUND_1", conference: "EAST", slot: 2, teams: ["NYK", "ATL"], next: ["E5", 2], results: "121211", nights: every2(-22, 6) },
  { key: "E3", round: "ROUND_1", conference: "EAST", slot: 3, teams: ["CLE", "ORL"], next: ["E6", 1], results: "1212121", nights: every2(-22, 7) },
  { key: "E4", round: "ROUND_1", conference: "EAST", slot: 4, teams: ["MIL", "PHI"], next: ["E6", 2], results: "212212", nights: every2(-22, 6) },
  { key: "W1", round: "ROUND_1", conference: "WEST", slot: 1, teams: ["OKC", "GSW"], next: ["W5", 1], results: "1111", nights: every2(-21, 4) },
  { key: "W2", round: "ROUND_1", conference: "WEST", slot: 2, teams: ["DEN", "DAL"], next: ["W5", 2], results: "112121", nights: every2(-21, 6) },
  { key: "W3", round: "ROUND_1", conference: "WEST", slot: 3, teams: ["SAS", "HOU"], next: ["W6", 1], results: "1221211", nights: every2(-21, 7) },
  { key: "W4", round: "ROUND_1", conference: "WEST", slot: 4, teams: ["LAL", "MIN"], next: ["W6", 2], results: "1212212", nights: every2(-21, 7) },
  { key: "E5", round: "CONF_SEMIS", conference: "EAST", slot: 1, teams: ["BOS", "NYK"], next: ["E7", 1], results: "1212", nights: [-6, -4, -2, 0] },
  { key: "E6", round: "CONF_SEMIS", conference: "EAST", slot: 2, teams: ["CLE", "PHI"], next: ["E7", 2], results: "112", nights: [-5, -3, 0] },
  { key: "W5", round: "CONF_SEMIS", conference: "WEST", slot: 1, teams: ["OKC", "DEN"], next: ["W7", 1], results: "1121", nights: [-6, -4, -2, 0] },
  { key: "W6", round: "CONF_SEMIS", conference: "WEST", slot: 2, teams: ["SAS", "MIN"], next: ["W7", 2], results: "212", nights: [-5, -3, -1] },
  { key: "E7", round: "CONF_FINALS", conference: "EAST", slot: 1, teams: null, next: ["F1", 1], results: "", nights: [] },
  { key: "W7", round: "CONF_FINALS", conference: "WEST", slot: 1, teams: null, next: ["F1", 2], results: "", nights: [] },
  { key: "F1", round: "NBA_FINALS", conference: null, slot: 1, teams: null, next: null, results: "", nights: [] },
];
/** Matchs à venir : [série, numéro, jours après le jour de réinitialisation, heure de Paris]. */
const UPCOMING: [string, number, number, string][] = [
  ["E6", 4, 1, "01:00"], ["W5", 5, 1, "03:30"], ["E5", 5, 1, "21:00"], ["W6", 5, 2, "02:00"],
  ["E6", 5, 2, "20:30"], ["E5", 6, 3, "01:00"], ["W5", 6, 3, "03:30"],
];
const TIP = ["01:00", "01:30", "02:00", "03:00", "03:30", "04:00"];
/** Scores imposés de la dernière nuit : [domicile, extérieur]. */
const FIXED_SCORES: Record<string, [number, number]> = { "E5-4": [106, 104], "E6-3": [118, 111], "W5-4": [109, 121] };
/** Équipe à domicile : 2-2-1-1-1. */
const homeIndex = (game: number) => ([1, 2, 5, 7].includes(game) ? 0 : 1);

type Match = {
  id: string; seriesKey: string; game: number; at: string; status: "FINISHED" | "IN_PROGRESS" | "SCHEDULED";
  home: string; away: string; homeScore: number | null; awayScore: number | null; night: string | null;
  ot: boolean; quarters: { homeTeam: number[]; awayTeam: number[] } | null; sheet: BoxScoreSheet | null;
};

function split(total: number, parts: number, label: string): number[] {
  const out: number[] = [];
  let left = total;
  for (let i = parts; i > 1; i--) {
    const v = Math.round(left / i) + between(`${label}:${i}`, -5, 5);
    out.push(v);
    left -= v;
  }
  return [...out, left];
}

function buildSheet(m: Match, stats: NbaStats): BoxScoreSheet {
  const side = (tri: string, score: number, which: "home" | "away", diff: number) => {
    const team = stats.equipes.find((e) => e.tricode === tri)!;
    const roster = stats.players.filter((p) => p.tricode === tri).sort((a, b) => b.minutes_avg - a.minutes_avg);
    const weight = roster.map((p) => p.pts_avg * (0.55 + 0.9 * draw(`${m.id}:${p.player_id}:pts`)));
    const sum = weight.reduce((a, b) => a + b, 0);
    const points = weight.map((w) => Math.floor((w / sum) * score));
    for (let i = 0; points.reduce((a, b) => a + b, 0) < score; i = (i + 1) % points.length) points[i]++;
    const minutesSum = roster.reduce((a, p) => a + p.minutes_avg, 0);
    const minutes = roster.map((p) => Math.floor((p.minutes_avg / minutesSum) * 240));
    minutes[0] += 240 - minutes.reduce((a, b) => a + b, 0);
    const players = roster.map((p, i) => {
      const near = (avg: number, key: string) => Math.max(0, Math.round(avg * (0.45 + 1.1 * draw(`${m.id}:${p.player_id}:${key}`))));
      const pts = points[i];
      const tpm = Math.min(near(p.fg3m_avg, "tpm"), Math.floor(pts / 3));
      const rest = pts - 3 * tpm;
      const ftm = (rest % 2) + 2 * Math.floor((rest / 2) * 0.3 * draw(`${m.id}:${p.player_id}:ftm`));
      const fgm = tpm + (rest - ftm) / 2;
      const tpa = tpm + between(`${m.id}:${p.player_id}:tpa`, 1, 5);
      const reb = near(p.reb_avg, "reb");
      const oreb = Math.round(reb * 0.22);
      return {
        id: p.player_id, name: `${p.first_name} ${p.family_name}`, short: `${p.first_name[0]}. ${p.family_name}`,
        jersey: String(between(`maillot:${p.player_id}`, 0, 55)), pos: i < 5 ? ["G", "G", "F", "F", "C"][i] : "", starter: i < 5,
        min: `${minutes[i]}:00`, pm: Math.round(diff * (0.3 + draw(`${m.id}:${p.player_id}:pm`))) + between(`${m.id}:${p.player_id}:pm2`, -6, 6),
        pts, reb, oreb, dreb: reb - oreb, ast: near(p.ast_avg, "ast"), stl: near(p.stl_avg, "stl"), blk: near(p.blk_avg, "blk"),
        tov: near(p.tov_avg, "tov"), pf: between(`${m.id}:${p.player_id}:pf`, 0, 5), fgm,
        fga: fgm + (tpa - tpm) + between(`${m.id}:${p.player_id}:fga`, 1, 7), tpm, tpa, ftm, fta: ftm + between(`${m.id}:${p.player_id}:fta`, 0, 2),
      };
    });
    const total = (key: "pts" | "reb" | "oreb" | "dreb" | "ast" | "stl" | "blk" | "tov" | "pf" | "fgm" | "fga" | "tpm" | "tpa" | "ftm" | "fta") =>
      players.reduce((a, p) => a + p[key], 0);
    return {
      side: which, tricode: tri, city: team.city, name: team.name, score, players, dnp: [],
      totals: {
        pts: total("pts"), reb: total("reb"), oreb: total("oreb"), dreb: total("dreb"), ast: total("ast"), stl: total("stl"), blk: total("blk"),
        tov: total("tov"), pf: total("pf"), fgm: total("fgm"), fga: total("fga"), tpm: total("tpm"), tpa: total("tpa"), ftm: total("ftm"), fta: total("fta"),
      },
    };
  };
  const h = m.homeScore!, a = m.awayScore!;
  return {
    v: 1, gameId: `00499${String(between(`jeu:${m.id}`, 10000, 99999))}`, date: boxScorePath(m.at, m.home, m.away).slice(0, 10), source: "test",
    updatedAt: m.at, teams: [side(m.away, a, "away", a - h), side(m.home, h, "home", h - a)],
  };
}

// ── Bonus ────────────────────────────────────────────────────────────────
type Idea = { text: string; check: (s: BoxScoreSheet, ot: boolean) => { won: boolean; reason: string } };

function ideasFor(m: Match, stats: NbaStats): Idea[] {
  const players = stats.players.filter((p) => p.tricode === m.home || p.tricode === m.away).filter((p) => p.pts_avg >= 11);
  const line = (sheet: BoxScoreSheet, id: number) => sheet.teams.flatMap((t) => t.players).find((p) => p.id === id)!;
  const prop = (p: NbaPlayer, stat: "pts" | "reb" | "ast" | "fg3m", threshold: number, text: string): Idea => ({
    text,
    check: (sheet) => {
      const l = line(sheet, p.player_id);
      const value = { pts: l.pts, reb: l.reb, ast: l.ast, fg3m: l.tpm }[stat];
      const box = { pts: l.pts, reb: l.reb, ast: l.ast, fg3m: l.tpm, stl: l.stl, blk: l.blk } as unknown as Parameters<typeof formatActualStatReason>[2];
      return { won: value >= threshold, reason: formatActualStatReason(l.name, stat, box) };
    },
  });
  const out: Idea[] = [];
  for (const p of players) {
    const name = `${p.first_name} ${p.family_name}`;
    const plus = between(`seuil:${m.id}:${p.player_id}`, -3, 7);
    const pts = Math.max(8, Math.round(p.pts_avg) + plus);
    out.push(prop(p, "pts", pts, `${name} marque au moins ${pts} points`));
    if (p.reb_avg >= 7) out.push(prop(p, "reb", Math.round(p.reb_avg) + 2, `${name} prend au moins ${Math.round(p.reb_avg) + 2} rebonds`));
    if (p.ast_avg >= 5) out.push(prop(p, "ast", Math.round(p.ast_avg) + 1, `${name} fait au moins ${Math.round(p.ast_avg) + 1} passes`));
    if (p.fg3m_avg >= 2.2) out.push(prop(p, "fg3m", Math.round(p.fg3m_avg) + 1, `${name} met au moins ${Math.round(p.fg3m_avg) + 1} paniers à 3 points`));
  }
  const total = 210 + 5 * between(`total:${m.id}`, 0, 5);
  out.push({
    text: `Plus de ${total} points au total dans le match`,
    check: (s) => {
      const sum = s.teams[0].score + s.teams[1].score;
      return { won: sum > total, reason: `Résolu automatiquement via le score officiel du match (${sum} points combinés).` };
    },
  });
  out.push({
    text: "Le match part en prolongation",
    check: (_s, ot) => ({ won: ot, reason: ot ? "Résolu automatiquement -- le match est allé en prolongation." : "Résolu automatiquement -- le match n'est pas allé en prolongation." }),
  });
  return out;
}

// ── Assemblage ───────────────────────────────────────────────────────────
export function buildDataset(nowMs: number, stats: NbaStats, teams: TeamRow[]) {
  const today = parisDateKey(nowMs);
  // Jour J du dernier récap : avant 9 h, la nuit du jour n'est pas close.
  const day = nowMs >= Date.parse(recapBoundaryIso(today)) ? today : addDays(today, -1);
  const at = (offset: number, hour: string, base = day) => parisLocalToUtcIso(`${addDays(base, offset)}T${hour}`);
  const teamId = (tri: string) => {
    const t = teams.find((x) => x.abbreviation === tri);
    if (!t) throw new Error(`Équipe absente de la base de test : ${tri}`);
    return t.id;
  };
  const triOf = new Map(teams.map((t) => [t.id, t.abbreviation]));
  const competitionId = uid("competition:playoffs");
  const userId = (slug: string) => uid(`joueur:${slug}`);
  const seriesId = (key: string) => uid(`serie:${key}`);

  // Matchs joués, en cours, à venir
  const matches: Match[] = [];
  for (const s of SERIES) {
    [...s.results].forEach((r, i) => {
      const game = i + 1, key = `${s.key}-${game}`;
      const home = s.teams![homeIndex(game)], away = s.teams![1 - homeIndex(game)];
      const winner = s.teams![Number(r) - 1];
      const ot = !FIXED_SCORES[key] && draw(`prolongation:${key}`) < 0.08;
      const losing = between(`perdant:${key}`, 92, 113);
      const margin = ot ? between(`ecart:${key}`, 2, 6) : Math.max(1, Math.round(22 * draw(`ecart:${key}`) ** 1.6) + 1);
      const [homeScore, awayScore] = FIXED_SCORES[key] ?? (winner === home ? [losing + margin, losing] : [losing, losing + margin]);
      const base = ot ? Math.min(homeScore, awayScore) - between(`avantot:${key}`, 6, 9) : 0;
      const m: Match = {
        id: uid(`match:${key}`), seriesKey: s.key, game, status: "FINISHED", home, away, homeScore, awayScore, ot,
        at: at(s.nights[i], TIP[between(`heure:${key}`, 0, TIP.length - 1)]), night: addDays(day, s.nights[i]),
        quarters: ot
          ? { homeTeam: [...split(base, 4, `${key}:h`), homeScore - base], awayTeam: [...split(base, 4, `${key}:a`), awayScore - base] }
          : { homeTeam: split(homeScore, 4, `${key}:h`), awayTeam: split(awayScore, 4, `${key}:a`) },
        sheet: null,
      };
      m.sheet = buildSheet(m, stats);
      matches.push(m);
    });
  }
  const liveStart = Math.max(Math.floor(nowMs / 3_600_000) * 3_600_000 - 3_600_000, Date.parse(recapBoundaryIso(day)));
  matches.push({
    id: uid("match:W6-4"), seriesKey: "W6", game: 4, status: "IN_PROGRESS", home: "MIN", away: "SAS", homeScore: 58, awayScore: 61, night: null, ot: false,
    at: new Date(liveStart).toISOString(), quarters: { homeTeam: [27, 31], awayTeam: [33, 28] }, sheet: null,
  });
  for (const [key, game, offset, hour] of UPCOMING) {
    const t = SERIES.find((s) => s.key === key)!.teams!;
    matches.push({
      id: uid(`match:${key}-${game}`), seriesKey: key, game, status: "SCHEDULED", home: t[homeIndex(game)], away: t[1 - homeIndex(game)],
      homeScore: null, awayScore: null, night: null, ot: false, at: at(offset, hour, today), quarters: null, sheet: null,
    });
  }
  const official = (m: Match): OfficialMatch => ({
    id: m.id, status: m.status, homeTeamId: teamId(m.home), awayTeamId: teamId(m.away), homeScore: m.homeScore, awayScore: m.awayScore,
  });
  const outcomes = new Map<string, SeriesOutcome>(
    SERIES.map((s) => {
      const own = matches.filter((m) => m.seriesKey === s.key).map(official);
      return [s.key, own.length ? deriveSeriesOutcome(own, "PLAYOFFS") : { status: "SCHEDULED" as const, winnerTeamId: null, scoreFormat: null }];
    }),
  );
  const firstTip = matches.map((m) => m.at).sort()[0];

  // Points gagnés, datés par nuit : servent aux classements quotidiens.
  const gains: { slug: string; night: string; points: number; winner: number; exact: number; bracket: number }[] = [];

  const predictions: Row[] = [];
  const bets: Row[] = [];
  const simPlayers: SimPlayer[] = stats.players.map((p) => ({
    id: p.player_id, firstName: p.first_name, familyName: p.family_name, tricode: p.tricode,
    avg: { pts: p.pts_avg, reb: p.reb_avg, ast: p.ast_avg, stl: p.stl_avg, blk: p.blk_avg, fg3m: p.fg3m_avg },
  }));
  const betRow = (slug: string, m: Match, text: string, extra: Row): Row => {
    const sim = evaluateBet(text, {
      scope: "MATCH", players: simPlayers,
      teams: [m.home, m.away].map((tri) => ({ id: teamId(tri), name: teams.find((t) => t.abbreviation === tri)!.name, tricode: tri })),
    });
    const placedAt = new Date(Date.parse(m.at) - between(`pose:${slug}:${m.id}`, 3, 15) * 3_600_000).toISOString();
    const common: Row = {
      id: uid(`bonus:${slug}:${m.id}`), competition_id: competitionId, user_id: userId(slug), scope: "MATCH", series_id: seriesId(m.seriesKey), match_id: m.id,
      description: text, submitted_at: placedAt, created_at: placedAt, updated_at: placedAt, rejected_at: null,
      proposed_category: "FUN_OFF_COURT", validated_category: null, proposed_difficulty: 3, validated_difficulty: null, suggested_difficulty: null,
      status: "SUBMITTED", is_auto_validated: false, validated_at: null, resolved_at: null, resolution_reason: null, refusal_reason: null,
      points_awarded: null, scored_at: null, is_calculable: null, calculated_proba: null,
      structured_player_name: null, structured_player_id: null, structured_team_id: null, structured_stat: null, structured_threshold: null, structured_comparison: null,
    };
    if (sim.kind !== "CALCULATED") return { ...common, is_calculable: false, ...extra };
    const difficulty = probaToDifficulty(sim.proba);
    return {
      ...common, proposed_category: sim.category, validated_category: sim.category, proposed_difficulty: difficulty, validated_difficulty: difficulty,
      suggested_difficulty: difficulty, status: "VALIDATED", is_auto_validated: true, validated_at: placedAt, is_calculable: true, calculated_proba: sim.proba,
      structured_player_name: sim.player ? `${sim.player.firstName} ${sim.player.familyName}` : null, structured_player_id: sim.player?.id ?? null,
      structured_team_id: sim.teamId, structured_stat: sim.stat, structured_threshold: sim.threshold, structured_comparison: sim.comparison, ...extra,
    };
  };

  for (const p of PLAYERS) {
    for (const m of matches) {
      const key = `${p.slug}:${m.id}`;
      const upcoming = m.status === "SCHEDULED";
      // À venir : seuls les deux premiers matchs sont déjà pronostiqués par une partie des joueurs.
      const early = upcoming && m.at > at(1, "12:00", today);
      const plays = upcoming ? !early && draw(`joue:${key}`) < p.activity * 0.7 && !(p.slug === THOMAS && m.seriesKey === "W5") : draw(`joue:${key}`) < p.activity;
      if (plays || (p.slug === THOMAS && m.night === day)) {
        const favourite = [m.home, m.away].includes(p.team) ? p.team : null;
        let pick = draw(`choix:${key}`) < 0.6 ? m.home : m.away;
        let margin = between(`marge:${key}`, 2, 15);
        if (m.status === "FINISHED") {
          const winner = m.homeScore! > m.awayScore! ? m.home : m.away;
          const loser = winner === m.home ? m.away : m.home;
          const right = favourite && draw(`coeur:${key}`) < 0.7 ? favourite === winner : draw(`flair:${key}`) < p.skill;
          pick = right ? winner : loser;
          const actual = Math.abs(m.homeScore! - m.awayScore!);
          if (draw(`precision:${key}`) < p.skill * 0.55) margin = Math.max(1, actual + between(`proche:${key}`, -3, 3));
        } else if (favourite) pick = favourite;
        // Dernière nuit de Thomas : un raté avec Boston, une belle pioche ailleurs.
        if (p.slug === THOMAS && m.night === day) {
          if (m.seriesKey === "E5") [pick, margin] = ["BOS", 7];
          if (m.seriesKey === "E6") [pick, margin] = ["PHI", 7];
          if (m.seriesKey === "W5") [pick, margin] = ["OKC", 9];
        }
        const placedAt = new Date(Date.parse(m.at) - between(`quand:${key}`, 2, 14) * 3_600_000).toISOString();
        const row = { predictedWinnerTeamId: teamId(pick), predictedMargin: margin, isFrozen: !upcoming };
        const score = scoreMatchPrediction(row, official(m));
        const scoredAt = m.status === "FINISHED" ? new Date(Date.parse(m.at) + 3 * 3_600_000).toISOString() : null;
        predictions.push({
          id: uid(`prono:${key}`), competition_id: competitionId, user_id: userId(p.slug), match_id: m.id, predicted_winner_team_id: row.predictedWinnerTeamId,
          predicted_margin: margin, status: "VALIDATED", validated_at: placedAt, is_auto_validated: false,
          is_winner_correct: score.isWinnerCorrect, margin_diff: score.marginDiff, winner_points: score.winnerPoints, margin_bonus_points: score.marginBonusPoints,
          scored_at: scoredAt, created_at: placedAt, updated_at: scoredAt ?? placedAt,
        });
        if (m.night) {
          gains.push({
            slug: p.slug, night: m.night, points: (score.winnerPoints ?? 0) + (score.marginBonusPoints ?? 0), winner: score.isWinnerCorrect ? 1 : 0,
            exact: score.marginDiff === 0 ? 1 : 0, bracket: 0,
          });
        }
      }

      // Bonus : ceux de Thomas sur les derniers matchs sont choisis, pas tirés.
      const thomasPick = p.slug === THOMAS ? ({ "W6-3": "won", "E5-4": "lost", "W5-4": "won" } as Record<string, string>)[`${m.seriesKey}-${m.game}`] : undefined;
      const wants = thomasPick || (upcoming ? !early && draw(`parie:${key}`) < p.bets * 0.6 : draw(`parie:${key}`) < p.bets * (SERIES.find((s) => s.key === m.seriesKey)!.round === "ROUND_1" ? 0.55 : 1));
      if (!wants || (upcoming && p.slug === THOMAS)) continue;
      const ideas = ideasFor(m, stats);
      let idea = ideas[Math.floor(draw(`idee:${key}`) * ideas.length)];
      if (thomasPick) {
        idea = ideas.filter((x) => !x.text.startsWith("Le match")).sort((a, b) => draw(`t:${a.text}`) - draw(`t:${b.text}`)).find((x) => x.check(m.sheet!, m.ot).won === (thomasPick === "won")) ?? idea;
      }
      if (m.status !== "FINISHED") {
        bets.push(betRow(p.slug, m, idea.text, {}));
        continue;
      }
      const { won, reason } = idea.check(m.sheet!, m.ot);
      const resolvedAt = new Date(Date.parse(m.at) + 3.5 * 3_600_000).toISOString();
      const row = betRow(p.slug, m, idea.text, { status: won ? "WON" : "LOST", resolution_reason: reason, resolved_at: resolvedAt, scored_at: resolvedAt, updated_at: resolvedAt });
      if (row.validated_difficulty == null) throw new Error(`Bonus non calculable dans le jeu de données : ${idea.text}`);
      row.points_awarded = won ? BET_DIFFICULTY_POINTS[row.validated_difficulty as number] : 0;
      bets.push(row);
      gains.push({ slug: p.slug, night: m.night!, points: row.points_awarded as number, winner: 0, exact: 0, bracket: 0 });
    }
  }

  // Bonus « à la main » : en attente (calculé), en attente d'un admin, refusé.
  const byKey = (key: string) => matches.find((m) => `${m.seriesKey}-${m.game}` === key)!;
  const replaceBet = (row: Row) => {
    const i = bets.findIndex((b) => b.id === row.id);
    if (i >= 0) bets[i] = row; else bets.push(row);
  };
  replaceBet(betRow(THOMAS, byKey("W6-4"), "Victor Wembanyama marque au moins 30 points", {}));
  replaceBet(betRow(THOMAS, byKey("E6-4"), "Tyrese Maxey marque au moins 28 points", {}));
  replaceBet(betRow("lea", byKey("W5-5"), "Un spectateur attrape le ballon et refuse de le rendre", {}));
  replaceBet(betRow("mehdi", byKey("E6-4"), "Le coach de Cleveland jette sa veste avant la mi-temps", {}));
  {
    const m = byKey("E6-2");
    const old = bets.findIndex((b) => b.user_id === userId(THOMAS) && b.match_id === m.id);
    if (old >= 0) {
      const g = gains.findIndex((x) => x.slug === THOMAS && x.night === m.night && x.winner === 0 && x.exact === 0 && x.points === bets[old].points_awarded);
      gains.splice(g, 1);
      bets.splice(old, 1);
    }
    const refusedAt = new Date(Date.parse(m.at) - 2 * 3_600_000).toISOString();
    bets.push(betRow(THOMAS, m, "Mitchell fait un gros match", {
      status: "REJECTED", refusal_reason: "Trop vague : précise le joueur, la statistique et le nombre à atteindre.", rejected_at: refusedAt, updated_at: refusedAt,
      is_calculable: false, proposed_category: "FUN_OFF_COURT",
    }));
  }

  // Brackets
  const FORMATS: SeriesFormatValue[] = ["4-0", "4-1", "4-2", "4-3"];
  const brackets: Row[] = [];
  const picks: Row[] = [];
  const nightOfSeriesEnd = (key: string) => addDays(day, SERIES.find((s) => s.key === key)!.nights.at(-1)!);
  for (const p of PLAYERS) {
    const filled = new Date(Date.parse(firstTip) - between(`bracket:${p.slug}`, 5, 60) * 3_600_000).toISOString();
    const bracketId = uid(`bracket:${p.slug}`);
    brackets.push({ id: bracketId, user_id: userId(p.slug), competition_id: competitionId, is_validated: true, validated_at: filled, is_auto_validated: false, created_at: filled, updated_at: filled });
    const chosen = new Map<string, string>();
    for (const s of SERIES) {
      const feeders = SERIES.filter((x) => x.next?.[0] === s.key).sort((a, b) => a.next![1] - b.next![1]);
      const pair = s.round === "ROUND_1" ? s.teams! : ([chosen.get(feeders[0].key)!, chosen.get(feeders[1].key)!] as [string, string]);
      const outcome = outcomes.get(s.key)!;
      const real = outcome.winnerTeamId ? triOf.get(outcome.winnerTeamId)! : null;
      let pick = pair[draw(`vainqueur:${p.slug}:${s.key}`) < 0.62 ? 0 : 1];
      if (pair.includes(p.team)) pick = p.team;
      else if (real && pair.includes(real) && draw(`lucide:${p.slug}:${s.key}`) < p.skill) pick = real;
      chosen.set(s.key, pick);
      const format = outcome.scoreFormat && draw(`format:${p.slug}:${s.key}`) < 0.3 ? outcome.scoreFormat : FORMATS[between(`format2:${p.slug}:${s.key}`, 0, 3)];
      const score = scoreBracketPick(
        { predictedWinnerTeamId: teamId(pick), predictedScoreFormat: format }, s.round, outcome,
        { a: teamId(pair[0]), b: teamId(pair[1]) }, { a: s.teams ? teamId(s.teams[0]) : null, b: s.teams ? teamId(s.teams[1]) : null },
      );
      picks.push({
        id: uid(`pick:${p.slug}:${s.key}`), competition_id: competitionId, bracket_id: bracketId, series_id: seriesId(s.key), predicted_winner_team_id: teamId(pick),
        predicted_score_format: format, is_winner_correct: score.isWinnerCorrect, is_score_exact: score.isScoreExact, is_matchup_correct: score.isMatchupCorrect,
        winner_points: score.winnerPoints, exact_score_points: score.exactScorePoints, matchup_points: score.matchupPoints,
        scored_at: s.teams ? at(0, "08:00") : null, created_at: filled, updated_at: filled,
      });
      const seriesPoints = (score.winnerPoints ?? 0) + (score.exactScorePoints ?? 0);
      if (outcome.status === "FINISHED") gains.push({ slug: p.slug, night: nightOfSeriesEnd(s.key), points: seriesPoints, winner: 0, exact: 0, bracket: seriesPoints });
      if (score.matchupPoints) {
        const known = feeders.map((f) => nightOfSeriesEnd(f.key)).sort().at(-1)!;
        gains.push({ slug: p.slug, night: known, points: score.matchupPoints, winner: 0, exact: 0, bracket: score.matchupPoints });
      }
    }
  }

  // Classements quotidiens, puis semaines figées
  const FIRST_SNAPSHOT = -23;
  const standingsOn = (date: string) => {
    const rows = PLAYERS.map((p) => {
      const mine = gains.filter((g) => g.slug === p.slug && g.night <= date);
      const sum = (k: "points" | "winner" | "exact" | "bracket") => mine.reduce((a, g) => a + g[k], 0);
      return { user_id: userId(p.slug), total_points: sum("points"), correct_match_winners: sum("winner"), exact_margins: sum("exact"), bracket_points: sum("bracket") };
    });
    const ranks = assignRanks(rows as Parameters<typeof assignRanks>[0]);
    return rows.map((r) => ({ ...r, rank: ranks.get(r.user_id)! }));
  };
  const snapshots: Row[] = [];
  const byDate = new Map<string, ReturnType<typeof standingsOn>>();
  for (let d = FIRST_SNAPSHOT; d <= 0; d++) {
    const date = addDays(day, d);
    const rows = standingsOn(date);
    byDate.set(date, rows);
    for (const { bracket_points, ...r } of rows) {
      void bracket_points;
      snapshots.push({ id: uid(`classement:${date}:${r.user_id}`), competition_id: competitionId, snapshot_date: date, created_at: recapBoundaryIso(date), ...r });
    }
  }
  const weeklyRankings: Row[] = [];
  const weeklyChampions: Row[] = [];
  const firstDate = addDays(day, FIRST_SNAPSHOT);
  for (let monday = addDays(day, -(isoWeekday(day) - 1)); monday > firstDate; monday = addDays(monday, -7)) {
    const start = addDays(monday, -7) < firstDate ? firstDate : addDays(monday, -7);
    weeklyRankings.push({
      id: uid(`semaine:${monday}`), competition_id: competitionId, week_end_date: monday, start_snapshot_date: start, end_snapshot_date: monday,
      tiebreak_available: true, frozen_by: "CRON", frozen_at: recapBoundaryIso(monday),
    });
    const before = new Map(byDate.get(start)!.map((r) => [r.user_id, r]));
    const week = byDate.get(monday)!.map((r) => {
      const b = before.get(r.user_id)!;
      return { user_id: r.user_id, points: r.total_points - b.total_points, w: r.correct_match_winners - b.correct_match_winners, e: r.exact_margins - b.exact_margins };
    }).sort((a, b) => b.points - a.points || b.w - a.w || b.e - a.e);
    for (const c of week.filter((x) => x.points > 0 && x.points === week[0].points && x.w === week[0].w && x.e === week[0].e)) {
      weeklyChampions.push({
        id: uid(`champion:${monday}:${c.user_id}`), competition_id: competitionId, week_end_date: monday, user_id: c.user_id, points: c.points,
        correct_match_winners: c.w, exact_margins: c.e, created_at: recapBoundaryIso(monday),
      });
    }
  }

  // Compétition précédente, archivée
  const cupId = uid("competition:cup");
  const cupDate = at(-32, "11:00");
  const cupPlayers = PLAYERS.slice(0, 15).map((p) => {
    const winners = Math.round(4 + 6 * p.skill * (0.6 + 0.8 * draw(`coupe:${p.slug}`)));
    const margin = between(`coupe-marge:${p.slug}`, 2, 14), bracket = 20 * between(`coupe-bracket:${p.slug}`, 0, 6), bonus = 5 * between(`coupe-bonus:${p.slug}`, 0, 9);
    return {
      user_id: userId(p.slug), pseudo_snapshot: p.pseudo, correct_match_winners: winners, exact_margins: between(`coupe-exact:${p.slug}`, 0, 2),
      margin_bonus_points: margin, matches_points: winners * 10 + margin, bracket_points: bracket, bets_points: bonus, total_points: winners * 10 + margin + bracket + bonus,
    };
  });
  const cupRanks = assignRanks(cupPlayers as unknown as Parameters<typeof assignRanks>[0]);
  const archives = cupPlayers.map((r) => ({ id: uid(`archive:${r.user_id}`), competition_id: cupId, rank: cupRanks.get(r.user_id)!, created_at: cupDate, ...r }));
  const best = (k: "correct_match_winners" | "exact_margins" | "bracket_points") => [...cupPlayers].sort((a, b) => b[k] - a[k])[0];
  const superlatives = ([["NOSTRADAMUS", "correct_match_winners"], ["SNIPER", "exact_margins"], ["BRACKET_KING", "bracket_points"]] as const).map(([kind, k]) => ({
    id: uid(`superlatif:${kind}`), competition_id: cupId, kind, user_id: best(k).user_id, pseudo_snapshot: best(k).pseudo_snapshot, value: best(k)[k], created_at: cupDate,
  }));

  // Messages
  const messages: Row[] = [];
  const reactions: Row[] = [];
  const addChat = (channel: string, lines: ChatLine[], scope: Row) =>
    lines.forEach(([author, daysAgo, hour, body, reacts], i) => {
      const id = uid(`message:${channel}:${i}`), created_at = at(-daysAgo, hour);
      messages.push({ id, user_id: userId(author), body, created_at, league_id: null, peer_id: null, ...scope });
      for (const [who, emoji] of reacts ?? []) reactions.push({ message_id: id, user_id: userId(who), emoji, created_at });
    });
  addChat("general", GENERAL_CHAT, { scope_type: "GLOBAL" });
  addChat("potes", LEAGUE_CHAT, { scope_type: "LEAGUE", league_id: uid("ligue:potes") });
  addChat("admin", ADMIN_THREAD, { scope_type: "DIRECT", peer_id: userId(THOMAS) });

  const joined = (slug: string) => at(-between(`inscription:${slug}`, 34, 70), "19:00");
  const users = [...PLAYERS.map((p) => ({ ...p, role: "PLAYER" })), { ...ADMIN, team: "BOS", bio: undefined, role: "ADMIN" }].map((p) => ({
    id: userId(p.slug), slug: p.slug, email: `${p.slug}@example.com`, pseudo: p.pseudo,
    profile: {
      role: p.role, status: "ACTIVE", favorite_team_id: teamId(p.team), bio: p.bio ?? null, created_at: joined(p.slug), age_confirmed_at: joined(p.slug), is_test: false,
    },
  }));

  const created = at(-26, "12:00");
  const tables: [string, Row[]][] = [
    ["competitions", [
      { id: cupId, name: "NBA Cup", type: "NBA_CUP", status: "ARCHIVED", bracket_deadline: at(-45, "20:00"), archived_at: cupDate, created_at: at(-50, "12:00"), theme_key: "nba_cup", weekly_ranking: false, weekly_popup: false, night_journal: false, night_journal_settings: {} },
      { id: competitionId, name: "Playoffs NBA", type: "PLAYOFFS", status: "ACTIVE", bracket_deadline: firstTip, archived_at: null, created_at: created, theme_key: "playoffs", weekly_ranking: true, weekly_popup: false, night_journal: true, night_journal_settings: { autoPublish: true, maxFallbacks: 999, holdOnProvisional: false } },
    ]],
    ["competition_secrets", [{ competition_id: competitionId, join_code: "PANIER" }]],
    // Semaine habillée d'exemple, toujours sur la semaine en cours. Identifiant et
    // dates fixés : l'empreinte reste la même d'une remise à zéro à l'autre.
    ["weekly_themes", [{
      id: uid(`theme:${currentWeekEndDate(nowMs)}`), competition_id: competitionId, week_end_date: currentWeekEndDate(nowMs),
      name: "Semaine du Nouvel An", question: "Qui sera le premier champion de 2027 ?", team_abbreviations: ["SAS", "GSW"],
      status: "PUBLISHED", published_at: created, created_at: created,
    }]],
    // Du dernier tour vers le premier : next_series_id doit déjà exister.
    ...(["NBA_FINALS", "CONF_FINALS", "CONF_SEMIS", "ROUND_1"] as const).map((round): [string, Row[]] => [
      "series",
      SERIES.filter((s) => s.round === round).map((s) => {
        const o = outcomes.get(s.key)!;
        return {
          id: seriesId(s.key), competition_id: competitionId, round, conference: s.conference, slot_index: s.slot, team1_id: s.teams ? teamId(s.teams[0]) : null,
          team2_id: s.teams ? teamId(s.teams[1]) : null, official_status: o.status, official_winner_team_id: o.winnerTeamId, official_score_format: o.scoreFormat,
          next_series_id: s.next ? seriesId(s.next[0]) : null, next_series_slot: s.next?.[1] ?? null, created_at: created,
        };
      }),
    ]),
    ["matches", matches.map((m) => ({
      id: m.id, competition_id: competitionId, series_id: seriesId(m.seriesKey), game_number: m.game, scheduled_at: m.at, status: m.status, home_team_id: teamId(m.home),
      away_team_id: teamId(m.away), home_score: m.homeScore, away_score: m.awayScore, went_to_ot: m.status === "FINISHED" ? m.ot : null, quarter_scores: m.quarters, created_at: created,
    }))],
    ["match_predictions", predictions],
    ["bets", bets],
    ["brackets", brackets],
    ["bracket_picks", picks],
    ["leaderboard_snapshots", snapshots],
    ["weekly_rankings", weeklyRankings],
    ["weekly_champions", weeklyChampions],
    ["competition_archives", archives],
    ["competition_superlatives", superlatives],
    ["leagues", LEAGUES.map((l) => ({ id: uid(`ligue:${l.slug}`), name: l.name, created_by_user_id: userId(l.owner), created_at: at(-20, "18:00") }))],
    ["league_secrets", LEAGUES.map((l) => ({ league_id: uid(`ligue:${l.slug}`), code: l.code }))],
    ["league_memberships", LEAGUES.flatMap((l) => l.members.map((m) => ({ league_id: uid(`ligue:${l.slug}`), user_id: userId(m), joined_at: at(-19, "18:00") })))],
    ["chat_messages", messages],
    ["chat_message_reactions", reactions],
    ["user_last_seen", PLAYERS.map((p) => ({ user_id: userId(p.slug), last_seen_at: at(-between(`vu:${p.slug}`, 0, 2), "08:45") }))],
    ["stats_equipes", stats.equipes],
    ["stats_joueurs", stats.players.map((p) => ({ player_id: p.player_id, first_name: p.first_name, family_name: p.family_name }))],
    ["stats_team_form", stats.form.map((f) => ({ ...f, computed_at: at(0, "08:00") }))],
    ["stats_player_season", stats.players.map((p) => ({ ...Object.fromEntries(Object.entries(p).filter(([k]) => k !== "tricode")), computed_at: at(0, "08:00") }))],
  ];
  const sheets = matches.filter((m) => m.sheet).map((m) => ({ path: boxScorePath(m.at, m.home, m.away), sheet: m.sheet! }));
  const finalStandings = byDate.get(day)!;
  return { day, today, competitionId, users, tables, sheets, finalStandings, matches };
}

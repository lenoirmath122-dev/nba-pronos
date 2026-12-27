import { assignRanks } from "@/lib/scoring/ranking";
import type {
  BonusFact,
  BonusStatut,
  Collectif,
  MatchFact,
  NightFacts,
  NightInput,
  NightMatch,
  PlayerNight,
  PronoFact,
  Scenario,
  StandingRow,
} from "./types";

// Couche FAITS du Journal de la nuit : points par élément, rangs avant/après
// (ex aequo 1, 1, 3), évolution de rang, scénarios « Ma nuit », collectif.
//
// Points de la nuit = somme par élément : match_predictions.points_awarded
// (INCLUT déjà l'écart : ne jamais ajouter margin_bonus_points) + bets.
// points_awarded des bonus rattachés aux matchs de la nuit + bonus de
// compétition. Brouillons exclus. Pas de « total − snapshot » (bug des deux
// nuits additionnées, GAPS 22/11) : le snapshot ne sert qu'au contrôle croisé
// (warnings.ts).

const EXCLUDED_BET_STATUS = new Set(["DRAFT", "CANCELLED", "REJECTED"]);

export function matchLabel(m: NightMatch): string {
  return `${m.home.abbr} ${m.homeScore ?? "?"}–${m.awayScore ?? "?"} ${m.away.abbr}`;
}

/** Score cumulé après `n` quart-temps, « 42-54 » (domicile-extérieur). */
function scoreAfter(m: NightMatch, n: number): string | null {
  const q = m.quarterScores;
  if (!q || q.home.length < n || q.away.length < n) return null;
  const sum = (xs: number[]) => xs.slice(0, n).reduce((a, b) => a + b, 0);
  return `${sum(q.home)}-${sum(q.away)}`;
}

function margin(m: NightMatch): number | null {
  return m.homeScore == null || m.awayScore == null ? null : Math.abs(m.homeScore - m.awayScore);
}

/** Rangs « compétition » (1, 1, 3) avec le départage du classement de l'appli
 *  (assignRanks : total, bons vainqueurs, écarts exacts, bracket). Sans champs
 *  de départage, seul le total compte. `tied` = autre joueur à égalité complète. */
export function rankByTotal(rows: StandingRow[]): Map<string, { rank: number; total: number; tied: boolean }> {
  const rankable = rows.map((r) => ({
    user_id: r.playerId,
    total_points: r.total,
    correct_match_winners: r.correctMatchWinners ?? 0,
    exact_margins: r.exactMargins ?? 0,
    bracket_points: r.bracketPoints ?? 0,
  }));
  const ranks = assignRanks(rankable);
  const key = (r: (typeof rankable)[number]) => `${r.total_points}|${r.correct_match_winners}|${r.exact_margins}|${r.bracket_points}`;
  const sizes = new Map<string, number>();
  for (const r of rankable) sizes.set(key(r), (sizes.get(key(r)) ?? 0) + 1);
  const out = new Map<string, { rank: number; total: number; tied: boolean }>();
  for (const r of rankable) out.set(r.user_id, { rank: ranks.get(r.user_id)!, total: r.total_points, tied: (sizes.get(key(r)) ?? 0) > 1 });
  return out;
}

const BONUS_STATUT: Record<string, BonusStatut> = { WON: "réussi", LOST: "raté", VALIDATED: "en attente" };

function scenarioOf(row: { points: number; pronos: PronoFact[]; bonus: BonusFact[]; bonusCompetition: unknown[] }, won: number): Scenario {
  const hasBonus = row.bonus.length > 0 || row.bonusCompetition.length > 0;
  if (!row.pronos.length && !hasBonus) return "aucun_prono";
  if (!row.pronos.length) return "bonus_seul";
  if (row.points === 0) return "zero_point";
  if (won === 0 && row.bonus.some((b) => b.statut === "réussi")) return "sauve_par_le_bonus";
  if (row.pronos.some((p) => p.ecartExact)) return "ecart_exact";
  if (won === row.pronos.length && row.bonus.length > 0 && row.bonus.every((b) => b.statut === "réussi")) return "sans_faute";
  return won === row.pronos.length ? "bon_vainqueur" : "nuit_mitigee";
}

export function formatNextMatch(next: NonNullable<NightInput["nextMatch"]>): { iso: string; libelle: string } {
  const when = new Date(next.scheduledAt).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return { iso: next.scheduledAt, libelle: `${next.away.name} @ ${next.home.name}, ${when}` };
}

export function computeNightFacts(input: NightInput): NightFacts {
  const eligible = input.players.filter((p) => !p.isTest && p.status === "ACTIVE");
  const eligibleIds = new Set(eligible.map((p) => p.id));
  const mentionable = new Set(eligible.filter((p) => !p.popupMentionsOptOut).map((p) => p.id));
  const matchById = new Map(input.matches.map((m) => [m.id, m]));

  type Acc = PlayerNight;
  const per = new Map<string, Acc>(
    eligible.map((p) => [
      p.id,
      {
        id: p.id,
        label: p.label,
        mentionnable: mentionable.has(p.id),
        points: 0,
        pronos: [],
        bonus: [],
        bonusCompetition: [],
        rang: null,
        rangAvant: null,
        evolution: null,
        premierClassement: false,
        retardSurDevant: 0,
        retardSurLeader: 0,
        bonsVainqueurs: { bons: 0, total: 0 },
        scenario: "aucun_prono",
      },
    ]),
  );

  const preds = input.predictions.filter((p) => p.status !== "DRAFT" && matchById.has(p.matchId) && eligibleIds.has(p.playerId));
  for (const p of preds) {
    const row = per.get(p.playerId)!;
    const m = matchById.get(p.matchId)!;
    const pts = p.pointsAwarded ?? 0;
    row.points += pts;
    row.pronos.push({
      matchId: m.id,
      match: matchLabel(m),
      choix: p.predictedWinner,
      ecartPrevu: p.predictedMargin,
      ecartReel: margin(m),
      bonVainqueur: p.isWinnerCorrect,
      ecartExact: p.marginDiff === 0,
      pointsVainqueur: p.winnerPoints ?? 0,
      pointsEcart: p.marginBonusPoints ?? 0,
      pointsTotal: pts,
      calcule: p.scored,
    });
  }

  const bets = input.bets.filter((b) => b.matchId != null && matchById.has(b.matchId) && !EXCLUDED_BET_STATUS.has(b.status) && eligibleIds.has(b.playerId));
  for (const b of bets) {
    const row = per.get(b.playerId)!;
    const pts = b.pointsAwarded ?? 0;
    row.points += pts;
    row.bonus.push({
      matchId: b.matchId!,
      enonce: b.description,
      statut: BONUS_STATUT[b.status] ?? "en attente",
      points: pts,
      preuve: b.resolutionReason,
      proba: b.proba,
      horsMatch: b.subjectInMatch === false,
    });
  }
  for (const c of input.competitionBonuses ?? []) {
    const row = per.get(c.playerId);
    if (!row) continue;
    row.points += c.pointsAwarded;
    row.bonusCompetition.push({ label: c.label, points: c.pointsAwarded, ...(c.detail ? { detail: c.detail } : {}) });
  }

  // Classement avant / après (joueurs éligibles seulement)
  const beforeRows = input.standingsBefore.filter((r) => per.has(r.playerId));
  const afterRows = input.standingsAfter.filter((r) => per.has(r.playerId));
  const before = rankByTotal(beforeRows);
  const after = rankByTotal(afterRows);
  const firstRanking = beforeRows.every((r) => r.total === 0);
  const leaderTotal = afterRows.reduce((mx, r) => Math.max(mx, r.total), 0);

  for (const row of per.values()) {
    const a = after.get(row.id);
    const b = before.get(row.id);
    row.premierClassement = firstRanking;
    row.rang = a ? { rang: a.rank, exAequo: a.tied, total: a.total } : null;
    row.rangAvant = firstRanking || !b ? null : b.rank;
    row.evolution = a && row.rangAvant != null ? row.rangAvant - a.rank : null;
    if (a) {
      const ahead = afterRows.filter((r) => r.total > a.total).sort((x, y) => x.total - y.total)[0];
      row.retardSurDevant = ahead ? ahead.total - a.total : 0;
      row.retardSurLeader = leaderTotal - a.total;
    }
    const won = row.pronos.filter((p) => p.bonVainqueur).length;
    row.bonsVainqueurs = { bons: won, total: row.pronos.length };
    row.scenario = scenarioOf(row, won);
  }

  // Collectif
  const matchs: MatchFact[] = input.matches.map((m) => {
    const homeWins = (m.homeScore ?? 0) > (m.awayScore ?? 0);
    const picks = preds.filter((p) => p.matchId === m.id);
    const counts = new Map<string, number>();
    for (const p of picks) counts.set(p.predictedWinner, (counts.get(p.predictedWinner) ?? 0) + 1);
    return {
      id: m.id,
      score: matchLabel(m),
      vainqueur: (homeWins ? m.home : m.away).name,
      vainqueurAbbr: (homeWins ? m.home : m.away).abbr,
      perdant: (homeWins ? m.away : m.home).name,
      ecart: margin(m) ?? 0,
      prolongation: m.wentToOt,
      quarts: m.quarterScores
        ? `${m.quarterScores.home.map((h, i) => `${h}-${m.quarterScores!.away[i]}`).join(", ")} (${m.home.abbr}-${m.away.abbr})`
        : null,
      miTemps: scoreAfter(m, 2),
      apresTroisQuarts: scoreAfter(m, 3),
      stats: m.stats ?? null,
      choixVainqueur: [...counts].map(([abbr, n]) => ({ abbr, n })).sort((x, y) => y.n - x.n),
      pronostiqueurs: picks.length,
    };
  });
  const active = [...per.values()].filter((r) => r.pronos.length || r.bonus.length || r.bonusCompetition.length);
  const collectif: Collectif = {
    matchs,
    participants: active.length,
    pronosValides: preds.length,
    bonusTranches: bets.filter((b) => b.status === "WON" || b.status === "LOST").length,
    bonusReussis: bets.filter((b) => b.status === "WON").length,
    bonusEnAttente: bets.filter((b) => b.status === "VALIDATED").length,
    prochainMatch: input.nextMatch ? formatNextMatch(input.nextMatch) : null,
  };

  return {
    nuit: input.nightId,
    competition: input.competition,
    dateParution: input.recapDate,
    collectif,
    joueurs: Object.fromEntries(per),
    mentionnables: [...mentionable],
  };
}

import "server-only";
import {
  predictBackcourtTurnover,
  predictBlockOnPlayer,
  predictBuzzerBeater,
  predictCombo,
  predictComparison,
  predictLastBasket,
  predictOvertime,
  predictOverUnder,
  predictPeriodTeamOutcome,
  predictPlayerPeriodStat,
  predictRosterCount,
  predictRosterSplit,
  predictSeriesStat,
  predictSuperlative,
  predictTeamStat,
  predictTechnicalFoulsCount,
  predictTotalPoints,
  predictTotalTeamStat,
  predictTotalTimeouts,
  type ComboCondition,
  type DuelOperand,
  type RosterSplitKind,
} from "./statsService";
import { TOTAL_EVEN_RATE } from "./matchStatCodes";
import type { PeriodCode, PeriodOutcomeKind } from "./periodStatCodes";
import type { StatCode } from "./statCodes";
import type { TeamStatCode } from "./teamStatCodes";

// Refait le calcul d'un pari DÉJÀ analysé, à partir de ses champs `structured_*` :
// aucun appel à l'IA. Les seuils stockés sont déjà stricts et les joueurs déjà
// identifiés, donc le sens du pari ne peut pas changer entre les deux calculs.

type Comparison = "OVER" | "UNDER";
type OperandMeta = { kind: "PLAYER" | "TEAM"; player_ids?: number[] | null; team_id?: string | null; stat: string };
type ConditionMeta = {
  kind: "PLAYER" | "TEAM";
  player_ids?: number[] | null;
  team_id?: string | null;
  stats: string[];
  threshold: number | null;
  comparison: Comparison;
};

export type StoredBet = {
  id: string;
  scope: "MATCH" | "SERIES";
  match_id: string | null;
  series_id: string;
  validated_at: string | null;
  structured_player_id: number | null;
  structured_player_name: string | null;
  structured_team_id: string | null;
  structured_stat: string | null;
  structured_threshold: number | null;
  structured_comparison: Comparison | null;
  structured_negation: boolean | null;
  structured_duel: { left: OperandMeta; right: OperandMeta; relation: "GT" | "DIFF_LT" | "OR"; multiplier: number } | null;
  structured_combo: { conditions: ({ or: ConditionMeta[] } | ConditionMeta)[] } | null;
  structured_period: {
    period: string | null;
    outcome_kind: string | null;
    team_id: string | null;
    player_id: number | null;
    exact_count: boolean | null;
  } | null;
  structured_roster_split: { kind: RosterSplitKind; team_id: string; stat: string } | null;
  structured_roster_count: {
    scope: "MATCH" | "team1" | "team2";
    pool: "ALL" | "STARTERS";
    count_relation: "AT_LEAST" | "MORE_THAN" | "FEWER_THAN";
    min_players: number;
    player_ids: number[];
  } | null;
  structured_superlative: { stat: string } | null;
  structured_technical_fouls_count: {
    scope: "MATCH" | "team1" | "team2";
    count_relation: "AT_LEAST" | "MORE_THAN" | "FEWER_THAN" | "EXACTLY";
  } | null;
  structured_last_basket: boolean | null;
  structured_block_on_player: { blocker_player_id: number; victim_player_id: number } | null;
};

export const STORED_BET_COLUMNS =
  "id, scope, match_id, series_id, validated_at, structured_player_id, structured_player_name, structured_team_id, " +
  "structured_stat, structured_threshold, structured_comparison, structured_negation, structured_duel, structured_combo, " +
  "structured_period, structured_roster_split, structured_roster_count, structured_superlative, " +
  "structured_technical_fouls_count, structured_last_basket, structured_block_on_player";

export type RecalcContext = {
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  /** Jour NBA (New York) du match, ou du premier match pour une série. */
  nbaDate: string;
  /** Ordre [team1, team2] vu par l'IA à la soumission. */
  teamNames: [string, string] | null;
  /** Pari série : équipe actuelle du joueur. */
  playerTeamName?: string | null;
};

export type RecalcOutcome =
  | { kind: "PROBA"; proba: number }
  /** Rien à recalculer (joueur absent des deux équipes : proba 0 par construction). */
  | { kind: "KEEP" }
  | { kind: "FAILED" };

const conditionsOf = (group: { or: ConditionMeta[] } | ConditionMeta): ConditionMeta[] => ("or" in group ? group.or : [group]);

/** Clés d'objet triées : deux contenus égaux donnent le même texte. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== null && v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

const sorted = (values: unknown[]): string[] => values.map(canonical).sort();

/** Même clé = même pari, quel que soit l'ordre des joueurs, des stats ou des
 *  conditions. Deux paris de même clé reçoivent la même proba (règle R3). */
export function betIdentityKey(bet: StoredBet): string {
  const operand = (o: OperandMeta) => ({ kind: o.kind, stat: o.stat, team: o.team_id, players: sorted(o.player_ids ?? []) });
  const duel = bet.structured_duel ?? null;
  // « A > B » n'est pas « B > A » ; un écart ou un « l'un ou l'autre » est symétrique.
  const symmetric = duel !== null && duel.relation !== "GT" && duel.multiplier === 1;
  const sides = duel ? [operand(duel.left), operand(duel.right)] : [];
  return canonical({
    target: bet.scope === "MATCH" ? bet.match_id : bet.series_id,
    player: bet.structured_player_id ?? bet.structured_player_name?.trim().toLowerCase(),
    team: bet.structured_team_id,
    stat: bet.structured_stat,
    threshold: bet.structured_threshold === null ? null : Number(bet.structured_threshold),
    comparison: bet.structured_comparison,
    negation: bet.structured_negation || null,
    duel: duel && { relation: duel.relation, multiplier: duel.multiplier, sides: symmetric ? sorted(sides) : sides },
    combo:
      bet.structured_combo &&
      sorted(
        bet.structured_combo.conditions.map((group) =>
          sorted(
            conditionsOf(group).map((c) => ({
              kind: c.kind,
              team: c.team_id,
              players: sorted(c.player_ids ?? []),
              stats: sorted(c.stats),
              threshold: c.threshold,
              comparison: c.comparison,
            })),
          ),
        ),
      ),
    period: bet.structured_period,
    split: bet.structured_roster_split,
    count: bet.structured_roster_count && { ...bet.structured_roster_count, player_ids: null },
    superlative: bet.structured_superlative,
    technicals: bet.structured_technical_fouls_count,
    lastBasket: bet.structured_last_basket || null,
    block: bet.structured_block_on_player,
  });
}

/** Forme acceptée par le service à la place d'un nom (find_player). */
const byId = (playerId: number) => `id:${playerId}`;

export async function recalcStoredBet(bet: StoredBet, ctx: RecalcContext): Promise<RecalcOutcome> {
  const proba = await predict(bet, ctx);
  if (proba === "KEEP") return { kind: "KEEP" };
  return proba === null || !Number.isFinite(proba) || proba < 0 || proba > 1 ? { kind: "FAILED" } : { kind: "PROBA", proba };
}

async function predict(bet: StoredBet, ctx: RecalcContext): Promise<number | null | "KEEP"> {
  const match = [ctx.homeTeamName, ctx.awayTeamName, ctx.nbaDate] as const;
  const side = (teamId: string | null | undefined): "domicile" | "exterieur" | null =>
    teamId === ctx.homeTeamId ? "domicile" : teamId === ctx.awayTeamId ? "exterieur" : null;
  const scopeSide = (scope: "MATCH" | "team1" | "team2"): "MATCH" | "domicile" | "exterieur" | null => {
    if (scope === "MATCH") return "MATCH";
    const name = ctx.teamNames?.[scope === "team1" ? 0 : 1];
    return name === ctx.homeTeamName ? "domicile" : name === ctx.awayTeamName ? "exterieur" : null;
  };
  const threshold = bet.structured_threshold === null ? null : Number(bet.structured_threshold);
  const comparison = bet.structured_comparison;
  const stat = bet.structured_stat;

  if (bet.scope === "SERIES") {
    // Joueur d'une autre équipe, confirmé à la soumission : proba 0 définitive.
    if (bet.structured_player_id === null && bet.structured_player_name) return "KEEP";
    if (bet.structured_player_id === null || !stat || !ctx.playerTeamName) return null;
    const result = await predictSeriesStat(
      byId(bet.structured_player_id), stat as StatCode, threshold, comparison,
      ctx.homeTeamName, ctx.awayTeamName, ctx.playerTeamName, ctx.nbaDate,
    );
    return result?.proba ?? null;
  }

  if (bet.structured_combo) {
    const groups: ComboCondition[][] = [];
    for (const group of bet.structured_combo.conditions) {
      const conditions: ComboCondition[] = [];
      for (const c of conditionsOf(group)) {
        const team = c.kind === "TEAM" ? side(c.team_id) : null;
        if (c.kind === "TEAM" ? !team : !c.player_ids?.length) return null;
        conditions.push({
          kind: c.kind,
          players: c.kind === "PLAYER" ? c.player_ids!.map(byId) : undefined,
          team: team ?? undefined,
          stats: c.stats,
          threshold: c.threshold,
          comparison: c.comparison,
        });
      }
      groups.push(conditions);
    }
    return (await predictCombo(groups, ...match))?.proba ?? null;
  }

  if (bet.structured_duel) {
    const { left, right, relation, multiplier } = bet.structured_duel;
    const operand = (o: OperandMeta): DuelOperand | null => {
      if (o.kind === "PLAYER") return o.player_ids?.length ? { kind: "PLAYER", players: o.player_ids.map(byId), stat: o.stat } : null;
      const team = side(o.team_id);
      return team ? { kind: "TEAM", team, stat: o.stat } : null;
    };
    const [l, r] = [operand(left), operand(right)];
    return l && r ? ((await predictComparison(l, r, relation, multiplier, threshold, ...match))?.proba ?? null) : null;
  }

  if (bet.structured_period) {
    const p = bet.structured_period;
    if (p.player_id !== null) {
      if (!p.period || !stat) return null;
      const result = await predictPlayerPeriodStat(byId(p.player_id), stat as StatCode, p.period as PeriodCode, threshold, comparison, ...match);
      return result?.proba ?? null;
    }
    // Pari de période sur un joueur absent des deux équipes.
    if (!p.outcome_kind) return bet.structured_player_name ? "KEEP" : null;
    const team = side(p.team_id);
    if (p.team_id && !team) return null;
    const result = await predictPeriodTeamOutcome(
      p.outcome_kind as PeriodOutcomeKind, p.period as PeriodCode | null, team, p.exact_count, threshold, comparison, ...match,
    );
    return result?.proba ?? null;
  }

  if (bet.structured_roster_split) {
    const { kind, stat: splitStat, team_id } = bet.structured_roster_split;
    const team = side(team_id);
    if (!team || threshold === null || !comparison) return null;
    return (await predictRosterSplit(kind, splitStat as StatCode, team, threshold, comparison, ...match))?.proba ?? null;
  }

  if (bet.structured_roster_count) {
    const rc = bet.structured_roster_count;
    const scope = scopeSide(rc.scope);
    if (!scope || !stat) return null;
    const result = await predictRosterCount(
      scope, rc.pool, stat as StatCode, threshold, comparison, rc.min_players, rc.count_relation, ...match,
    );
    return result?.proba ?? null;
  }

  if (bet.structured_technical_fouls_count) {
    const { scope, count_relation } = bet.structured_technical_fouls_count;
    const target = scope === "MATCH" ? "MATCH" : side(bet.structured_team_id);
    if (!target || threshold === null) return null;
    return (await predictTechnicalFoulsCount(target, threshold, count_relation, ...match))?.proba ?? null;
  }

  if (bet.structured_block_on_player) {
    const { blocker_player_id, victim_player_id } = bet.structured_block_on_player;
    return (await predictBlockOnPlayer(byId(blocker_player_id), byId(victim_player_id), ...match))?.proba ?? null;
  }

  if (bet.structured_player_id !== null) {
    const player = byId(bet.structured_player_id);
    if (bet.structured_superlative) {
      return (await predictSuperlative(player, bet.structured_superlative.stat as StatCode, ...match))?.proba ?? null;
    }
    if (bet.structured_last_basket) return (await predictLastBasket(player, ...match))?.proba ?? null;
    if (!stat) return null;
    return (await predictOverUnder(player, stat as StatCode, threshold, comparison, ctx.nbaDate, ctx))?.proba ?? null;
  }
  // Joueur nommé sans identifiant : il ne joue pour aucune des deux équipes.
  if (bet.structured_player_name) return "KEEP";
  if (!stat) return null;

  if (bet.structured_team_id) {
    const team = side(bet.structured_team_id);
    if (!team || threshold === null || !comparison) return null;
    const isHome = team === "domicile";
    const [own, opponent] = isHome ? [ctx.homeTeamName, ctx.awayTeamName] : [ctx.awayTeamName, ctx.homeTeamName];
    return (await predictTeamStat(stat as TeamStatCode, own, opponent, isHome, threshold, comparison, ctx.nbaDate))?.proba ?? null;
  }

  if (stat === "total_even") return bet.structured_negation ? 1 - TOTAL_EVEN_RATE : TOTAL_EVEN_RATE;

  const event =
    stat === "went_to_ot" ? predictOvertime
    : stat === "had_backcourt_turnover" ? predictBackcourtTurnover
    : stat === "had_buzzer_beater" ? predictBuzzerBeater
    : null;
  if (event) {
    const result = await event(...match);
    return result ? (bet.structured_negation ? 1 - result.proba : result.proba) : null;
  }
  if (!stat.startsWith("total_") || threshold === null || !comparison) return null;
  const [home, away, date] = match;
  const total =
    stat === "total_points" ? await predictTotalPoints(home, away, threshold, comparison, date)
    : stat === "total_timeouts" ? await predictTotalTimeouts(home, away, threshold, comparison, date)
    : await predictTotalTeamStat(stat.slice("total_".length) as TeamStatCode, home, away, threshold, comparison, date);
  return total?.proba ?? null;
}

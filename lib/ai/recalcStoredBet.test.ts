import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./statsService");
import * as stats from "./statsService";
import { betIdentityKey, recalcStoredBet, type RecalcContext, type StoredBet } from "./recalcStoredBet";

const EMPTY: StoredBet = {
  id: "b", scope: "MATCH", match_id: "m1", series_id: "s1", validated_at: null,
  structured_player_id: null, structured_player_name: null, structured_team_id: null, structured_stat: null,
  structured_threshold: null, structured_comparison: null, structured_negation: null, structured_duel: null,
  structured_combo: null, structured_period: null, structured_roster_split: null, structured_roster_count: null,
  structured_superlative: null, structured_technical_fouls_count: null, structured_last_basket: null,
  structured_block_on_player: null,
};
const bet = (fields: Partial<StoredBet>): StoredBet => ({ ...EMPTY, ...fields });
// team1 de la série joue ici à l'extérieur : l'ordre team1/team2 n'est pas l'ordre domicile/extérieur.
const CTX: RecalcContext = {
  homeTeamId: "h", awayTeamId: "a", homeTeamName: "Celtics", awayTeamName: "Heat", nbaDate: "2026-12-31",
  teamNames: ["Heat", "Celtics"], playerTeamName: "Heat",
};
const MATCH = ["Celtics", "Heat", "2026-12-31"];
const OK = { proba: 0.4 } as never;

beforeEach(() => vi.clearAllMocks());

describe("recalcStoredBet : chaque forme stockée appelle le bon calcul", () => {
  const cases: [string, Partial<StoredBet>, keyof typeof stats, unknown[]][] = [
    ["joueur", { structured_player_id: 7, structured_stat: "pts", structured_threshold: 24, structured_comparison: "OVER" }, "predictOverUnder", ["id:7", "pts", 24, "OVER", "2026-12-31", CTX]],
    ["équipe à l'extérieur", { structured_team_id: "a", structured_stat: "reb", structured_threshold: 45, structured_comparison: "OVER" }, "predictTeamStat", ["reb", "Heat", "Celtics", false, 45, "OVER", "2026-12-31"]],
    ["total de points", { structured_stat: "total_points", structured_threshold: 220, structured_comparison: "UNDER" }, "predictTotalPoints", ["Celtics", "Heat", 220, "UNDER", "2026-12-31"]],
    ["temps morts", { structured_stat: "total_timeouts", structured_threshold: 9, structured_comparison: "OVER" }, "predictTotalTimeouts", ["Celtics", "Heat", 9, "OVER", "2026-12-31"]],
    ["total de rebonds", { structured_stat: "total_reb", structured_threshold: 90, structured_comparison: "OVER" }, "predictTotalTeamStat", ["reb", "Celtics", "Heat", 90, "OVER", "2026-12-31"]],
    ["prolongation", { structured_stat: "went_to_ot" }, "predictOvertime", MATCH],
    ["meilleur marqueur", { structured_player_id: 7, structured_stat: "pts", structured_superlative: { stat: "pts" } }, "predictSuperlative", ["id:7", "pts", ...MATCH]],
    ["dernier panier", { structured_player_id: 7, structured_last_basket: true }, "predictLastBasket", ["id:7", ...MATCH]],
    ["contre sur un joueur", { structured_block_on_player: { blocker_player_id: 1, victim_player_id: 2 } }, "predictBlockOnPlayer", ["id:1", "id:2", ...MATCH]],
    ["banc", { structured_roster_split: { kind: "BENCH_SUM", team_id: "h", stat: "pts" }, structured_threshold: 30, structured_comparison: "OVER" }, "predictRosterSplit", ["BENCH_SUM", "pts", "domicile", 30, "OVER", ...MATCH]],
    ["comptage d'une équipe", { structured_roster_count: { scope: "team1", pool: "ALL", count_relation: "AT_LEAST", min_players: 3, player_ids: [1, 2] }, structured_stat: "pts", structured_threshold: 9, structured_comparison: "OVER" }, "predictRosterCount", ["exterieur", "ALL", "pts", 9, "OVER", 3, "AT_LEAST", ...MATCH]],
    ["fautes techniques", { structured_technical_fouls_count: { scope: "team1", count_relation: "AT_LEAST" }, structured_team_id: "h", structured_threshold: 1 }, "predictTechnicalFoulsCount", ["domicile", 1, "AT_LEAST", ...MATCH]],
    ["quart d'une équipe", { structured_period: { period: "Q1", outcome_kind: "QUARTER_WINNER", team_id: "a", player_id: null, exact_count: null } }, "predictPeriodTeamOutcome", ["QUARTER_WINNER", "Q1", "exterieur", null, null, null, ...MATCH]],
    ["joueur sur un quart", { structured_period: { period: "Q4", outcome_kind: null, team_id: null, player_id: 7, exact_count: null }, structured_stat: "pts", structured_threshold: 9, structured_comparison: "OVER" }, "predictPlayerPeriodStat", ["id:7", "pts", "Q4", 9, "OVER", ...MATCH]],
    ["duel", { structured_duel: { left: { kind: "PLAYER", player_ids: [1], stat: "pts" }, right: { kind: "TEAM", team_id: "a", stat: "ast" }, relation: "GT", multiplier: 1 } }, "predictComparison", [{ kind: "PLAYER", players: ["id:1"], stat: "pts" }, { kind: "TEAM", team: "exterieur", stat: "ast" }, "GT", 1, null, ...MATCH]],
    ["combo", { structured_combo: { conditions: [{ or: [{ kind: "PLAYER", player_ids: [1], stats: ["pts"], threshold: 9, comparison: "OVER" }] }] } }, "predictCombo", [[[{ kind: "PLAYER", players: ["id:1"], team: undefined, stats: ["pts"], threshold: 9, comparison: "OVER" }]], ...MATCH]],
    ["série", { scope: "SERIES", structured_player_id: 7, structured_stat: "pts", structured_threshold: 40, structured_comparison: "OVER" }, "predictSeriesStat", ["id:7", "pts", 40, "OVER", "Celtics", "Heat", "Heat", "2026-12-31"]],
    ["banc contre banc", { structured_roster_split: { kind: "BENCH_VS", team_id: "a", stat: "pts" }, structured_threshold: 1, structured_comparison: "OVER" }, "predictRosterSplit", ["BENCH_VS", "pts", "exterieur", 1, "OVER", ...MATCH]],
    ["points dans chaque quart", { structured_period: { period: null, outcome_kind: "TEAM_POINTS_EACH_QUARTER", team_id: "h", player_id: null, exact_count: null }, structured_threshold: 26, structured_comparison: "OVER" }, "predictPeriodTeamOutcome", ["TEAM_POINTS_EACH_QUARTER", null, "domicile", null, 26, "OVER", ...MATCH]],
    ["devant à chaque quart", { structured_period: { period: null, outcome_kind: "LEADS_EACH_QUARTER", team_id: "h", player_id: null, exact_count: null } }, "predictPeriodTeamOutcome", ["LEADS_EACH_QUARTER", null, "domicile", null, null, null, ...MATCH]],
  ];
  it.each(cases)("%s", async (_, fields, fn, args) => {
    vi.mocked(stats[fn] as never as (...a: unknown[]) => Promise<unknown>).mockResolvedValue(OK);
    expect(await recalcStoredBet(bet(fields), CTX)).toEqual({ kind: "PROBA", proba: 0.4 });
    expect(stats[fn]).toHaveBeenCalledWith(...args);
  });

  it("total pair ou impair : constante, sans appel au service", async () => {
    expect(await recalcStoredBet(bet({ structured_stat: "total_even" }), CTX)).toEqual({ kind: "PROBA", proba: 0.488 });
    expect(await recalcStoredBet(bet({ structured_stat: "total_even", structured_negation: true }), CTX)).toEqual({ kind: "PROBA", proba: 0.512 });
  });
  it("négation d'un événement", async () => {
    vi.mocked(stats.predictBuzzerBeater).mockResolvedValue(OK);
    expect(await recalcStoredBet(bet({ structured_stat: "had_buzzer_beater", structured_negation: true }), CTX)).toEqual({ kind: "PROBA", proba: 0.6 });
  });
  it("service en panne, équipe inconnue ou proba aberrante : échec, rien à écrire", async () => {
    const fields = { structured_player_id: 7, structured_stat: "pts", structured_threshold: 24, structured_comparison: "OVER" } as const;
    vi.mocked(stats.predictOverUnder).mockResolvedValue(null);
    expect(await recalcStoredBet(bet(fields), CTX)).toEqual({ kind: "FAILED" });
    vi.mocked(stats.predictOverUnder).mockResolvedValue({ proba: Number.NaN } as never);
    expect(await recalcStoredBet(bet(fields), CTX)).toEqual({ kind: "FAILED" });
    expect(await recalcStoredBet(bet({ structured_team_id: "x", structured_stat: "reb", structured_threshold: 45, structured_comparison: "OVER" }), CTX)).toEqual({ kind: "FAILED" });
  });
  it("joueur absent des deux équipes : proba gardée", async () => {
    expect(await recalcStoredBet(bet({ structured_player_name: "X", structured_stat: "pts" }), CTX)).toEqual({ kind: "KEEP" });
  });
});

describe("betIdentityKey", () => {
  const condition = (id: number, stats: string[]) => ({ or: [{ kind: "PLAYER" as const, player_ids: [id], stats, threshold: 9, comparison: "OVER" as const }] });
  it("même combo dans un autre ordre : même clé", () => {
    const a = bet({ id: "1", structured_combo: { conditions: [condition(1, ["pts", "reb"]), condition(2, ["ast"])] } });
    const b = bet({ id: "2", structured_combo: { conditions: [condition(2, ["ast"]), condition(1, ["reb", "pts"])] } });
    expect(betIdentityKey(a)).toBe(betIdentityKey(b));
  });
  it("duel : A > B n'est pas B > A, mais un écart est symétrique", () => {
    const side = (id: number) => ({ kind: "PLAYER" as const, player_ids: [id], stat: "pts" });
    const duel = (l: number, r: number, relation: "GT" | "DIFF_LT") => bet({ structured_duel: { left: side(l), right: side(r), relation, multiplier: 1 }, structured_threshold: 5 });
    expect(betIdentityKey(duel(1, 2, "GT"))).not.toBe(betIdentityKey(duel(2, 1, "GT")));
    expect(betIdentityKey(duel(1, 2, "DIFF_LT"))).toBe(betIdentityKey(duel(2, 1, "DIFF_LT")));
  });
  it("seuil, joueur ou match différent : clé différente", () => {
    const base = { structured_player_id: 7, structured_stat: "pts", structured_threshold: 24, structured_comparison: "OVER" } as const;
    const key = betIdentityKey(bet(base));
    for (const change of [{ structured_threshold: 25 }, { structured_player_id: 8 }, { match_id: "m2" }, { structured_comparison: "UNDER" as const }]) {
      expect(betIdentityKey(bet({ ...base, ...change }))).not.toBe(key);
    }
  });
});

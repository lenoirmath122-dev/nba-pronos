// Paris ouverts le 28/12/2026 : stats d'équipe, points par quart-temps, banc contre banc,
// devant à chaque quart-temps, total pair ou impair.
import { describe, expect, it } from "vitest";
import { checkedInclusive } from "./inclusiveThreshold";
import { periodTeamFieldsComplete } from "./periodStatCodes";
import { statSelectColumns, teamRowsValue } from "./resolveBetsShared";
import { computePeriodTeamOutcome } from "./resolvePeriodBets";
import { versusOutcome } from "./resolveRosterSplitBets";
import { routeBetDescription } from "./structureAndScoreBet";
import { versusMultiplier } from "./structureRosterSplitBet";
import { parseTeamPctBet } from "./teamPctBet";

describe("aiguillage des phrases", () => {
  it.each([
    ["Les Lakers mettent plus de 40 paniers", "GENERAL"],
    ["Boston tente au moins 30 tirs à 3 points", "GENERAL"],
    ["Portland tire plus de lancers francs que Memphis", "GENERAL"],
    ["Le cumul des points est pair", "GENERAL"],
    ["SAS marque plus de 50 pts à la mi-temps", "PERIOD"],
    ["Detroit marque plus de 30pts dans le dernier quart temps", "PERIOD"],
    ["Warriors marque minimum 27pts par quart temps", "PERIOD"],
    ["Boston mène à chaque quart-temps", "PERIOD"],
    ["Le banc des Suns marque plus que le banc du Jazz", "ROSTER_SPLIT"],
    ["Le 5 majeur des Knicks marque plus de 2 fois plus que celui des Pistons", "ROSTER_SPLIT"],
  ])("%s -> %s", (text, route) => expect(routeBetDescription(text)).toBe(route));

  it("pourcentage à 2 points lu sans IA, jamais confondu avec le 3 points", () => {
    expect(parseTeamPctBet("Boston 55% à 2 pts")).toMatchObject({ stat: "fg2", threshold: expect.closeTo(0.55, 2) });
    expect(parseTeamPctBet("Boston +55% à 2pts")).toMatchObject({ stat: "fg2" });
    expect(parseTeamPctBet("Boston 35% à 3 pts")).toMatchObject({ stat: "fg3" });
  });
});

describe("seuils", () => {
  it("« plus de » strict, « minimum » et « au moins » inclus", () => {
    expect(checkedInclusive("Les Lakers mettent plus de 40 paniers", 40, "OVER", true)).toBe(false);
    expect(checkedInclusive("Boston tente au moins 30 tirs à 3 points", 30, "OVER", false)).toBe(true);
    expect(checkedInclusive("Warriors marque minimum 27pts par quart temps", 27, "OVER", false)).toBe(true);
  });

  it("multiplicateur : « au moins 2 fois » accepte exactement le double, « plus de 2 fois » non", () => {
    const bet = { threshold: 2, comparison: "OVER" as const, inclusive: false };
    const strict = versusMultiplier(bet, "Le 5 majeur des Knicks marque plus de 2 fois plus que celui des Pistons");
    const large = versusMultiplier({ ...bet, inclusive: true }, "Le banc des Suns marque au moins 2 fois plus que celui du Jazz");
    expect(strict).toBe(2);
    expect(versusOutcome(40, 20, strict, "OVER")).toBe(false);
    expect(versusOutcome(40, 20, large, "OVER")).toBe(true);
    expect(versusOutcome(39, 20, large, "OVER")).toBe(false);
  });
});

describe("résolution", () => {
  // Domicile : 28, 30, 27, 31. Extérieur : 25, 32, 26, 20.
  const match = {
    id: "m", status: "FINISHED", home_team_id: "H", away_team_id: "A", home_score: 116, away_score: 103,
    quarter_scores: { homeTeam: [28, 30, 27, 31], awayTeam: [25, 32, 26, 20] },
  } as Parameters<typeof computePeriodTeamOutcome>[6];
  const run = (...a: [Parameters<typeof computePeriodTeamOutcome>[0], Parameters<typeof computePeriodTeamOutcome>[1], boolean, number | null, "OVER" | "UNDER" | null]) =>
    computePeriodTeamOutcome(a[0], a[1], a[2], null, a[3], a[4], match)?.won;

  it("points d'une équipe sur une période", () => {
    expect(run("TEAM_POINTS", "H1", true, 57, "OVER")).toBe(true); // 58
    expect(run("TEAM_POINTS", "H1", true, 58, "OVER")).toBe(false);
    expect(run("TEAM_POINTS", "Q4", false, 21, "UNDER")).toBe(true); // 20
  });

  it("points dans chaque quart-temps", () => {
    expect(run("TEAM_POINTS_EACH_QUARTER", null, true, 26, "OVER")).toBe(true);
    expect(run("TEAM_POINTS_EACH_QUARTER", null, true, 27, "OVER")).toBe(false);
    expect(run("TEAM_POINTS_EACH_QUARTER", null, false, 33, "UNDER")).toBe(true);
  });

  it("devant à chaque quart-temps : score cumulé, même en perdant un quart (R8)", () => {
    expect(run("LEADS_EACH_QUARTER", null, true, null, null)).toBe(true); // perd le Q2, reste devant 58-57
    expect(run("LEADS_EACH_QUARTER", null, false, null, null)).toBe(false);
    const tied = { ...match, quarter_scores: { homeTeam: [28, 29, 27, 31], awayTeam: [25, 32, 26, 20] } } as typeof match;
    expect(computePeriodTeamOutcome("LEADS_EACH_QUARTER", null, true, null, null, null, tied)?.won).toBe(false);
  });

  it("champs exigés", () => {
    expect(periodTeamFieldsComplete("LEADS_EACH_QUARTER", null, null, null)).toBe(true);
    expect(periodTeamFieldsComplete("TEAM_POINTS_EACH_QUARTER", null, null, "OVER")).toBe(false);
  });

  it("pourcentage à 2 points = (paniers - 3 pts) / (tirs - 3 pts tentés)", () => {
    expect(statSelectColumns("fg2")).toBe("fgm, fg3m, fga, fg3a");
    expect(teamRowsValue("fg2", [{ fgm: 10, fg3m: 2, fga: 20, fg3a: 6 }, { fgm: 5, fg3m: 1, fga: 10, fg3a: 4 }])).toBeCloseTo(0.6);
    expect(teamRowsValue("fg2", [{ fgm: 0, fg3m: 0, fga: 0, fg3a: 0 }])).toBeNull();
  });
});

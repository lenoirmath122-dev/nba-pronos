// Paris « % de réussite d'une équipe » (teamPctBet.ts) -- déterministe, aucun
// appel IA ni base.

import { describe, it, expect } from "vitest";
import { parseTeamPctBet, resolveTeamSide, structureTeamPctBet } from "./teamPctBet";
import { routeBetDescription } from "./structureAndScoreBet";

const MATCH: [string, string] = ["Portland Trail Blazers", "Boston Celtics"];

describe("structureTeamPctBet — cas réel du 05/12/2026", () => {
  it("« Blazer à 32% de réussite à 3pts » -> Portland, fg3, au moins 32 %", () => {
    const s = structureTeamPctBet("Blazer à 32% de réussite à 3pts", MATCH);
    expect(s).toMatchObject({
      calculable: true,
      bet_subject: "TEAM_STAT",
      team_stat: { team: "team1", stat: "fg3", comparison: "OVER" },
    });
    // « au moins 32 % » : seuil strict à un epsilon sous 0.32 (inclusiveThreshold.ts).
    expect(s?.team_stat.threshold).toBeCloseTo(0.32, 5);
    expect(s?.team_stat.threshold).toBeLessThan(0.32);
  });
});

describe("parseTeamPctBet — formulations reconnues", () => {
  it.each([
    ["Blazer à 32% de réussite à 3pts", "blazer", "fg3", 0.32],
    ["Les Blazers à 32% à 3 pts", "blazers", "fg3", 0.32],
    ["Les Blazers à 50% à 2 points", "blazers", "fg2", 0.5],
    ["Blazers 32 % à 3 points.", "blazers", "fg3", 0.32],
    ["Les Trail Blazers shootent à 35,5% à trois points", "trail blazers", "fg3", 0.355],
    ["Portland à 32% de réussite derrière l'arc", "portland", "fg3", 0.32],
    ["Celtic 40% de loin ce soir", "celtic", "fg3", 0.4],
    ["Les Celtics auront 38% de réussite aux tirs à 3 points dans le match", "celtics", "fg3", 0.38],
    ["Laker à 80% de réussite aux lancers francs", "laker", "ft", 0.8],
    ["Les Lakers réussissent 80% aux lancers-francs", "lakers", "ft", 0.8],
    ["L'équipe des Celtics à 75% aux LF", "celtics", "ft", 0.75],
    ["Les 76ers à 45% aux tirs", "76ers", "fg", 0.45],
    ["Les Celtics finissent à 48% de réussite au tir", "celtics", "fg", 0.48],
  ])("%s", (description, teamText, stat, threshold) => {
    expect(parseTeamPctBet(description)).toEqual({ teamText, stat, threshold, comparison: "AT_LEAST" });
    expect(routeBetDescription(description)).toBe("TEAM_PCT");
  });

  it.each([
    ["Les Celtics à au moins 35% à 3pts", "AT_LEAST"],
    ["Les Celtics à 35% ou plus à 3pts", "AT_LEAST"],
    ["Les Celtics à plus de 35% à 3pts", "OVER"],
    ["Les Celtics dépassent les 35% à 3pts", "OVER"],
    ["Les Celtics à moins de 35% à 3pts", "UNDER"],
    ["Les Celtics à 35% maximum à 3pts", "AT_MOST"],
  ])("%s -> %s", (description, comparison) => {
    expect(parseTeamPctBet(description)?.comparison).toBe(comparison);
  });
});

describe("parseTeamPctBet — laissé à l'IA", () => {
  it.each([
    "Les Blazers à exactement 32% à 3pts",
    "Les Blazers ne dépassent pas 32% à 3pts",
    "Les Blazers à 32% à 3pts et gagnent",
    "Les Blazers à 32% à 3pts sur la série",
    "Les Blazers marquent 32 points",
    "Les Blazers mettent 12 paniers à 3 points",
    "Les Blazers à moins de 35% ou plus à 3pts",
    "Les Blazers à 320% à 3pts",
  ])("%s", (description) => {
    expect(structureTeamPctBet(description, MATCH)).toBeNull();
  });

  it("une période reste routée PERIOD", () => {
    expect(routeBetDescription("Les Blazers à 32% à 3pts à la mi-temps")).toBe("PERIOD");
  });

  it("joueur nommé ou équipe hors du match : pas de structuration", () => {
    expect(structureTeamPctBet("Curry à 40% à 3pts", MATCH)).toBeNull();
    expect(structureTeamPctBet("Les Lakers à 40% à 3pts", MATCH)).toBeNull();
    expect(structureTeamPctBet("Blazer à 32% à 3pts", null)).toBeNull();
  });
});

describe("resolveTeamSide", () => {
  it.each([
    ["blazer", MATCH, "team1"],
    ["trail blazer", MATCH, "team1"],
    ["portland blazers", MATCH, "team1"],
    ["boston", MATCH, "team2"],
    ["celtic", MATCH, "team2"],
    ["sixers", ["Philadelphia 76ers", "Miami Heat"], "team1"],
    ["heat", ["Philadelphia 76ers", "Miami Heat"], "team2"],
    ["golden state", ["Utah Jazz", "Golden State Warriors"], "team2"],
    ["los angeles", ["Los Angeles Lakers", "Los Angeles Clippers"], null],
    ["laker", ["Los Angeles Lakers", "Los Angeles Clippers"], "team1"],
  ] as [string, [string, string], string | null][])("%s", (text, teams, expected) => {
    expect(resolveTeamSide(text, teams)).toBe(expected);
  });
});

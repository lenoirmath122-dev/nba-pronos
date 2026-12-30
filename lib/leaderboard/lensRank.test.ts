import { describe, it, expect } from "vitest";
import type { LeaderboardRow } from "@/lib/queries/leaderboard";
import { applyLensRank } from "./lensRank";

function row(userId: string, rank: number, totalPoints: number, matchesPoints: number, bracketPoints: number): LeaderboardRow {
  return {
    userId,
    pseudo: userId,
    avatarUrl: null,
    teamAbbreviation: null,
    rank,
    totalPoints,
    matchesPoints,
    bracketPoints,
    betsPoints: 0,
    bonusPoints: 0,
    formPoints: 0,
    exactMarginsCount: 0,
    betsAttempted: 0,
    betsWon: 0,
    betsAvgDifficulty: null,
    isInactive: false,
    adminCorrectionsCount: 0,
    isCurrentUser: false,
    rankTrend: { kind: "flat", previousRank: rank, daysAgo: 1 },
  };
}

// Déjà triées par Bracket décroissant, comme les renvoie getLeaderboard.
const BY_BRACKET = [row("so", 2, 38, 18, 20), row("ana", 4, 33, 15, 18), row("laurie", 6, 27, 11, 18), row("batz", 1, 42, 30, 12)];

describe("applyLensRank", () => {
  it("Total : rangs et tendance d'origine conservés", () => {
    expect(applyLensRank(BY_BRACKET, "total")).toBe(BY_BRACKET);
  });

  it("Bracket : rang recalculé sur les points du bracket, ex-aequo partagés", () => {
    expect(applyLensRank(BY_BRACKET, "bracket").map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });

  it("joueur pas encore classé : laissé tel quel, sans compter dans les rangs", () => {
    const waiting = { ...row("zoe", 5, 0, 0, 0), rankTrend: null, notRanked: true };
    const ranked = applyLensRank([...BY_BRACKET, waiting], "bracket");
    expect(ranked.at(-1)).toBe(waiting);
    expect(ranked.slice(0, 4).map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });

  it("ordre croissant : le meilleur reste 1er", () => {
    const asc = [...BY_BRACKET].reverse();
    expect(applyLensRank(asc, "bracket").map((r) => r.rank)).toEqual([4, 2, 2, 1]);
  });

  it("Matchs (vue mobile) : rang sur matchs + paris", () => {
    const rows = [
      { ...row("a", 1, 40, 20, 20), betsPoints: 0 },
      { ...row("b", 2, 38, 10, 20), betsPoints: 15 },
    ];
    expect(applyLensRank(rows, "matchesBets").map((r) => r.rank)).toEqual([2, 1]);
  });

  it("hors Total : la tendance (rang général) est retirée", () => {
    expect(applyLensRank(BY_BRACKET, "matches").every((r) => r.rankTrend === null)).toBe(true);
  });
});

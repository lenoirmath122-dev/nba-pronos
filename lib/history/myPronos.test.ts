import { describe, expect, it } from "vitest";
import { cutAtDayBoundary, groupPronosByDay, isWinnerRight, parseShownCount, type MyProno } from "./myPronos";

const prono = (over: Partial<MyProno> = {}): MyProno => ({
  matchId: "m",
  scheduledAt: "2026-12-20T19:00:00Z",
  competitionName: "Christmas Cup",
  home: "BOS",
  away: "LAL",
  homeScore: 110,
  awayScore: 100,
  predictedWinner: "BOS",
  predictedMargin: 5,
  points: 3,
  ...over,
});

describe("historique des pronos", () => {
  it("groupe par jour et additionne les points", () => {
    const days = groupPronosByDay([prono(), prono({ points: 2 }), prono({ scheduledAt: "2026-12-19T19:00:00Z", points: null })]);
    expect(days.map((d) => [d.pronos.length, d.total])).toEqual([
      [2, 5],
      [1, null],
    ]);
  });
  it("dit bon ou raté d'après le score", () => {
    expect(isWinnerRight(prono())).toBe(true);
    expect(isWinnerRight(prono({ predictedWinner: "LAL" }))).toBe(false);
    expect(isWinnerRight(prono({ homeScore: null }))).toBeNull();
  });
  it("ne coupe jamais un jour en deux", () => {
    const rows = [prono(), prono(), prono({ scheduledAt: "2026-12-19T19:00:00Z" })];
    expect(cutAtDayBoundary(rows, 1)).toEqual({ rows: rows.slice(0, 2), hasMore: true });
    expect(cutAtDayBoundary(rows, 3).hasMore).toBe(false);
  });
  it("borne le nombre demandé dans l'adresse", () => {
    expect([undefined, "3", "40", "99999"].map(parseShownCount)).toEqual([20, 20, 40, 500]);
  });
});

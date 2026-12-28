import { describe, expect, it } from "vitest";
import { computeWeeklyStandings } from "@/lib/weekly/standings";
import { buildWeeklyPoints, mondayOf, weekSnapshotDates } from "./weeklyPoints";

const totals = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe("mondayOf", () => {
  it("ramène n'importe quel jour au lundi de sa semaine", () => {
    expect(mondayOf("2026-11-04")).toBe("2026-11-02"); // mercredi
    expect(mondayOf("2026-11-02")).toBe("2026-11-02"); // lundi
    expect(mondayOf("2026-11-08")).toBe("2026-11-02"); // dimanche
  });
});

describe("buildWeeklyPoints", () => {
  const weeks = [
    { weekStart: "2026-10-26", totals: totals({ me: 10, a: 20, b: 5 }) },
    { weekStart: "2026-11-02", totals: totals({ me: 25, a: 24, b: 5 }) },
  ];

  it("calcule les points de chaque semaine par différence de totaux", () => {
    const rows = buildWeeklyPoints("me", weeks, "2026-11-02");
    expect(rows.map((r) => r.points)).toEqual([10, 15]);
    expect(rows.map((r) => r.cumulative)).toEqual([10, 25]);
  });

  it("classe dans la portée, ex-aequo à égalité de rang", () => {
    const rows = buildWeeklyPoints("me", weeks, "2026-11-02");
    expect(rows.map((r) => r.rank)).toEqual([2, 1]);
  });

  it("donne la moyenne de la portée et repère la semaine en cours", () => {
    const rows = buildWeeklyPoints("me", weeks, "2026-11-02");
    expect(rows[1].scopeAverage).toBe(6.3); // (15 + 4 + 0) / 3 arrondi à 0,1
    expect(rows[0].isCurrent).toBe(false);
    expect(rows[1].isCurrent).toBe(true);
  });

  it("ignore les semaines où le joueur n'a pas encore de total", () => {
    const rows = buildWeeklyPoints("me", [{ weekStart: "2026-10-19", totals: totals({ a: 3 }) }, ...weeks], "2026-11-02");
    expect(rows).toHaveLength(2);
    expect(rows[0].points).toBe(10);
  });
});

describe("mêmes semaines que le classement hebdo", () => {
  // Instantanés datés du matin : celui du lundi ferme la semaine précédente.
  const byDate: Record<string, Record<string, number>> = {
    "2026-11-02": { me: 10, a: 20 },
    "2026-11-08": { me: 18, a: 22 },
    "2026-11-09": { me: 31, a: 25 },
  };
  const boundaries = weekSnapshotDates({
    dates: Object.keys(byDate),
    frozenEnds: new Map(),
    currentWeekStart: "2026-11-09",
  });

  it("ferme une semaine sur l'instantané du lundi suivant", () => {
    expect(boundaries).toEqual([
      { weekStart: "2026-10-26", date: "2026-11-02" },
      { weekStart: "2026-11-02", date: "2026-11-09" },
      { weekStart: "2026-11-09", date: null },
    ]);
  });

  it("donne le même total que le classement pour une semaine close", () => {
    const rows = (date: string) =>
      Object.entries(byDate[date]).map(([user_id, total_points]) => ({
        user_id,
        total_points,
        correct_match_winners: null,
        exact_margins: null,
      }));
    const ranking = computeWeeklyStandings(rows("2026-11-02"), rows("2026-11-09")).standings;
    const curve = buildWeeklyPoints(
      "me",
      boundaries.map((w) => ({ weekStart: w.weekStart, totals: totals(byDate[w.date ?? "2026-11-09"]) })),
      "2026-11-09",
    );
    expect(curve[1].points).toBe(ranking.find((s) => s.userId === "me")?.points);
  });

  it("suit la date retenue au figement et attend l'instantané du lundi", () => {
    expect(
      weekSnapshotDates({
        dates: ["2026-11-03", "2026-11-10"],
        frozenEnds: new Map([["2026-11-09", "2026-11-10"]]),
        currentWeekStart: "2026-11-16",
      }),
    ).toEqual([
      { weekStart: "2026-11-02", date: "2026-11-10" },
      { weekStart: "2026-11-09", date: null },
    ]);
  });
});

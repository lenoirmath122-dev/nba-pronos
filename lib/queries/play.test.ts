import { describe, expect, it } from "vitest";
import { competitionSchedule, competitionTagline, dailyDayLabel } from "./play";

const MATCH_DAYS = [
  "2026-12-17",
  "2026-12-18",
  "2026-12-19",
  "2026-12-20",
  "2026-12-21",
  "2026-12-22",
  "2026-12-23",
  ...Array<string>(5).fill("2026-12-25"),
];

describe("dailyDayLabel", () => {
  it("numérote d'après toutes les journées de la compétition", () => {
    expect(dailyDayLabel("2026-12-17", MATCH_DAYS)).toBe("Jour 1 · Match du 17/12");
    expect(dailyDayLabel("2026-12-20", MATCH_DAYS)).toBe("Jour 4 · Match du 20/12");
  });

  it("nomme le 25 « Christmas Day »", () => {
    expect(dailyDayLabel("2026-12-25", MATCH_DAYS)).toBe("Christmas Day · Match du 25/12");
  });

  it("sans calendrier : pas de numéro", () => {
    expect(dailyDayLabel("2026-12-20", [])).toBe("Match du 20/12");
  });
});

describe("competitionTagline", () => {
  it("donne dates et nombre de matchs", () => {
    expect(competitionTagline("Christmas Cup", competitionSchedule(MATCH_DAYS))).toBe(
      "Christmas Cup · 17–25 déc. · 12 matchs · gratuit"
    );
  });

  it("sans calendrier : nom seul", () => {
    expect(competitionTagline("Playoffs 2027", competitionSchedule([]))).toBe("Playoffs 2027");
  });
});

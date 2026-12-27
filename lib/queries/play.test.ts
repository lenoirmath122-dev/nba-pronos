import { describe, expect, it } from "vitest";
import { competitionSchedule, competitionTagline, groupByNight, splitNights, type UpcomingMatchRow } from "./play";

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

const card = (matchId: string, scheduledAt: string) => ({ matchId, scheduledAt }) as UpcomingMatchRow;
// Samedi 26/12/2026, 18 h à Paris.
const NOW = Date.parse("2026-12-26T17:00:00Z");

describe("groupByNight", () => {
  it("garde 21 h et 1 h (Paris) dans la même nuit", () => {
    const days = groupByNight(
      [
        card("a", "2026-12-26T20:00:00Z"),
        card("b", "2026-12-27T00:00:00Z"),
        card("c", "2026-12-27T03:30:00Z"),
        card("d", "2026-12-27T20:30:00Z"),
      ],
      NOW
    );
    expect(days.map((d) => [d.hint, d.label, d.matches.map((m) => m.matchId)])).toEqual([
      ["Ce soir", "Nuit du sam. 26 au dim. 27", ["a", "b", "c"]],
      ["Demain soir", "Nuit du dim. 27 au lun. 28", ["d"]],
    ]);
  });

  it("à 2 h du matin à Paris, la nuit en cours reste « Ce soir »", () => {
    const [day] = groupByNight([card("c", "2026-12-27T03:30:00Z")], Date.parse("2026-12-27T01:00:00Z"));
    expect(day.hint).toBe("Ce soir");
  });

  it("Match du jour : ajoute le rang de la journée", () => {
    const [day] = groupByNight([card("a", "2026-12-21T01:00:00Z")], Date.parse("2026-12-20T12:00:00Z"), MATCH_DAYS);
    expect(day.hint).toBe("Ce soir · Jour 4");
  });
});

describe("splitNights", () => {
  it("ne coupe jamais une nuit en deux", () => {
    const days = groupByNight([card("a", "2026-12-29T16:00:00Z"), card("b", "2026-12-30T01:00:00Z"), card("c", "2026-12-31T01:00:00Z")], NOW);
    const { near, far } = splitNights(days, NOW + 3 * 86_400_000);
    expect(near.map((d) => d.matches.length)).toEqual([2]);
    expect(far.map((d) => d.matches.length)).toEqual([1]);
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

import { describe, expect, it } from "vitest";
import { composeMatchesReminderMessage, formatMatchList, type ListedMatch } from "./matchList";

const m = (home: string, away: string, scheduledAt: string): ListedMatch => ({ home, away, scheduledAt });

// Décembre : Paris = UTC+1.
const nyk = m("NYK", "BOS", "2026-12-09T00:00:00Z");
const lal = m("LAL", "GSW", "2026-12-09T03:30:00Z");
const mia = m("MIA", "CHI", "2026-12-09T01:00:00Z");

describe("formatMatchList", () => {
  it("une ligne par match, triée par coup d'envoi, heure de Paris", () => {
    expect(formatMatchList([lal, nyk, mia])).toBe("NYK - BOS · 01:00\nMIA - CHI · 02:00\nLAL - GSW · 04:30");
  });
  it("exactement le maximum : pas de coupe", () => {
    expect(formatMatchList([nyk, mia, lal], "time", 3).split("\n")).toHaveLength(3);
  });
  it("au-delà du maximum : « +N autres » à la place du dernier", () => {
    const five = [nyk, mia, lal, m("DEN", "PHX", "2026-12-09T04:00:00Z"), m("DAL", "SAS", "2026-12-09T02:00:00Z")];
    expect(formatMatchList(five, "time", 4)).toBe("NYK - BOS · 01:00\nMIA - CHI · 02:00\nDAL - SAS · 03:00\n+2 autres");
    expect(formatMatchList([nyk, mia, lal], "time", 2)).toBe("NYK - BOS · 01:00\n+2 autres");
  });
});

describe("composeMatchesReminderMessage", () => {
  it("1 match : équipes et heure dans le corps", () => {
    expect(composeMatchesReminderMessage("MATCH_8H", [nyk])).toEqual({
      title: "Match ce soir",
      body: "NYK - BOS (01:00) : tu n'as pas encore pronostiqué.",
      url: "/play",
    });
    expect(composeMatchesReminderMessage("MATCH_TONIGHT", [nyk]).title).toBe("Match dans quelques heures");
  });
  it("plusieurs matchs : un seul push qui les liste", () => {
    const msg = composeMatchesReminderMessage("MATCH_8H", [lal, nyk]);
    expect(msg.title).toBe("2 matchs à pronostiquer ce soir");
    expect(msg.body).toBe("NYK - BOS · 01:00\nLAL - GSW · 04:30");
    expect(composeMatchesReminderMessage("MATCH_TONIGHT", [lal, nyk]).title).toBe("2 matchs dans quelques heures");
  });
});

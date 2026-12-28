import { describe, expect, it } from "vitest";
import { dailyRankLabel, nightHint, nightShortTitle, nightTitle } from "./matchNight";

describe("nightTitle", () => {
  it("nomme les deux jours de la nuit", () => {
    expect(nightTitle("2026-12-26")).toBe("Nuit du sam. 26 au dim. 27");
  });

  it("écrit les mois quand la nuit en change", () => {
    expect(nightTitle("2026-12-31")).toBe("Nuit du jeu. 31 déc. au ven. 1er janv.");
  });
});

describe("nightShortTitle", () => {
  it("garde les deux dates, sans les jours ni les mois", () => {
    expect(nightShortTitle("2026-12-28")).toBe("Nuit du 28 au 29");
    expect(nightShortTitle("2026-12-31")).toBe("Nuit du 31 au 1er");
  });
});

describe("nightHint", () => {
  it("ce soir, demain soir, puis le mois", () => {
    expect(nightHint("2026-12-27", "2026-12-27")).toBe("Ce soir");
    expect(nightHint("2026-12-28", "2026-12-27")).toBe("Demain soir");
    expect(nightHint("2027-01-01", "2026-12-31")).toBe("Demain soir");
    expect(nightHint("2027-03-20", "2026-12-27")).toBe("Mars 2027");
  });
});

describe("dailyRankLabel", () => {
  const days = ["2026-12-17", "2026-12-18", "2026-12-20", "2026-12-20", "2026-12-25"];
  it("numérote d'après toutes les journées", () => {
    expect(dailyRankLabel("2026-12-17", days)).toBe("Jour 1");
    expect(dailyRankLabel("2026-12-20", days)).toBe("Jour 3");
  });
  it("nomme le 25 « Christmas Day »", () => expect(dailyRankLabel("2026-12-25", days)).toBe("Christmas Day"));
  it("sans calendrier : rien", () => expect(dailyRankLabel("2026-12-20", [])).toBeNull());
});

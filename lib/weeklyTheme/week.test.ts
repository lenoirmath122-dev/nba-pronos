import { describe, expect, it } from "vitest";
import { currentWeekEndDate, journalWeekEndDate, weekRangeLabel } from "./week";

describe("currentWeekEndDate", () => {
  it("change le lundi à 9h, heure de Paris", () => {
    expect(currentWeekEndDate(Date.parse("2026-12-28T07:59:00Z"))).toBe("2026-12-28");
    expect(currentWeekEndDate(Date.parse("2026-12-28T08:00:00Z"))).toBe("2027-01-04");
    expect(currentWeekEndDate(Date.parse("2027-01-03T23:00:00Z"))).toBe("2027-01-04");
  });
});

describe("weekRangeLabel", () => {
  it("écrit les deux mois quand la semaine en change", () => {
    expect(weekRangeLabel("2027-01-04")).toBe("28 déc. – 3 janv.");
  });

  it("n'écrit le mois qu'une fois sinon", () => {
    expect(weekRangeLabel("2027-01-11")).toBe("4 – 10 janv.");
  });
});

describe("journalWeekEndDate", () => {
  it("rattache la nuit à la semaine qui s'achève au lundi suivant", () => {
    expect(journalWeekEndDate("2027-01-04")).toBe("2027-01-04");
    expect(journalWeekEndDate("2027-01-05")).toBe("2027-01-11");
    expect(journalWeekEndDate("2027-01-03")).toBe("2027-01-04");
  });
});

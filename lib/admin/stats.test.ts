import { describe, expect, it } from "vitest";
import { countByDay, parsePeriod, periodStartIso, reminderEffects, signupSources } from "./stats";

const NOW = Date.parse("2026-12-20T12:00:00Z");

describe("stats admin", () => {
  it("borne les périodes à minuit heure de Paris", () => {
    expect(periodStartIso("today", NOW, null)).toBe("2026-12-19T23:00:00.000Z");
    expect(periodStartIso("7", NOW, null)).toBe("2026-12-13T23:00:00.000Z");
    expect(periodStartIso("comp", NOW, "2026-12-01T00:00:00Z")).toBe("2026-12-01T00:00:00Z");
    expect(parsePeriod("x")).toBe("7");
  });

  it("compte par jour de Paris", () => {
    expect(countByDay({ pronos: ["2026-12-19T23:30:00Z", null], bets: ["2026-12-19T10:00:00Z"] })).toEqual([
      { day: "2026-12-20", pronos: 1, bets: 0 },
      { day: "2026-12-19", pronos: 0, bets: 1 },
    ]);
  });

  it("ne compte que les pronos dans les 2 h et avant le coup d'envoi", () => {
    const sends = [
      { group: "g", label: "Rappel", userId: "a", sentAt: "2026-12-19T18:00:00Z" },
      { group: "g", label: "Rappel", userId: "b", sentAt: "2026-12-19T18:00:00Z" },
    ];
    const prono = (userId: string, validatedAt: string, tipoffAt = "2026-12-20T00:00:00Z") => ({ userId, validatedAt, tipoffAt });
    const [effect] = reminderEffects(sends, [
      prono("a", "2026-12-19T19:00:00Z"),
      prono("a", "2026-12-19T20:30:00Z"),
      prono("b", "2026-12-19T19:00:00Z", "2026-12-19T18:30:00Z"),
    ]);
    expect(effect).toMatchObject({ recipients: 2, players: 1, pronos: 1 });
  });

  it("agrège les sources par visiteur", () => {
    const events = [
      { visitor_id: "v1", event: "visit", utm_source: "instagram", utm_medium: "social", utm_campaign: null },
      { visitor_id: "v1", event: "visit", utm_source: "tiktok", utm_medium: null, utm_campaign: null },
    ];
    expect(signupSources(events, new Set(["v1", "v2"]))).toEqual([
      { source: "instagram / social", count: 1 },
      { source: "Sans source (accès direct)", count: 1 },
    ]);
  });
});

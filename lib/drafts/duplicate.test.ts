import { describe, expect, it } from "vitest";
import { defaultAnnouncements } from "@/lib/announcements/content";
import { copyName, duplicateCompetitionPayload, duplicateDraftPayload } from "./duplicate";
import { editableSchema, emptyPayload, readPayload } from "./schema";

const announcements = (() => {
  const value = defaultAnnouncements("DAILY_MATCH", "Cup");
  return {
    popup: { ...value.popup, enabled: true, startsOn: "2027-01-01", endsOn: "2027-01-09" },
    launch: { ...value.launch, enabled: true, date: "2027-01-01" },
    presentation: "Bonjour",
  };
})();

describe("duplication", () => {
  it("brouillon : réglages et textes, jamais les dates, matchs ni semaines", () => {
    const source = emptyPayload("2026-12-01");
    source.calendar = { ...source.calendar, startsOn: "2027-01-01", endsOn: "2027-01-09", offDays: ["2027-01-02"], publishWindowDays: 3 };
    source.drawMode = "TEAMS";
    source.excluded = ["12"];
    source.weeks = [{ weekEndDate: "2027-01-04", name: "n", question: "q", teams: ["BOS"], publish: true, drawMode: null }];
    source.announcements = announcements;
    const copy = duplicateDraftPayload(source, "2027-02-01");
    expect(copy.calendar).toMatchObject({ startsOn: null, endsOn: null, offDays: [], publishFrom: "2027-02-01", publishWindowDays: 3 });
    expect(copy).toMatchObject({ drawMode: "TEAMS", picks: [], excluded: [], weeks: [], calendarDays: {}, check: null });
    expect(copy.announcements?.popup).toMatchObject({ enabled: true, startsOn: "", endsOn: "" });
    expect(copy.announcements?.launch.date).toBe("");
    expect(editableSchema.safeParse(copy).success).toBe(true);
  });

  it("compétition passée", () => {
    const copy = duplicateCompetitionPayload(
      { tagline: "t", theme_key: "inconnu", weekly_ranking: true, personal_bets: false, night_journal: true, night_journal_settings: { autoPublish: true }, publish_window_days: null, draw_mode: "RANDOM" },
      announcements,
      "2027-02-01",
    );
    expect(copy.identity).toEqual({ tagline: "t", themeKey: "default", weeklyRanking: true, personalBets: false, nightJournal: true, nightJournalAutoPublish: true });
    expect(copy.drawMode).toBe("RANDOM");
    expect(copy.calendar.publishWindowDays).toBe(7);
    expect(copy.announcements?.launch.date).toBe("");
    expect(editableSchema.safeParse(copy).success).toBe(true);
  });

  it("brouillon enregistré avant les réglages du Journal : identité conservée, Journal éteint", () => {
    const old = { identity: { tagline: "t", themeKey: "christmas", weeklyRanking: true, personalBets: false } };
    expect(readPayload(old, "2027-02-01").identity).toEqual({ ...old.identity, nightJournal: false, nightJournalAutoPublish: false });
  });

  it("nom limité à 80 caractères", () => {
    expect(copyName("x".repeat(80))).toHaveLength(80);
    expect(copyName("  ")).toBe("Sans nom (copie)");
  });
});

// Copie d'un brouillon ou d'une compétition passée : les réglages et les textes,
// jamais les dates, matchs, affiches, semaines, pronos, points ni envois.
import { readAnnouncements, type Announcements } from "@/lib/announcements/content";
import { DRAW_MODES, emptyPayload, THEME_KEYS, type DraftPayload, type DrawMode } from "./schema";

export function copyName(name: string): string {
  const suffix = " (copie)";
  return `${(name.trim() || "Sans nom").slice(0, 80 - suffix.length)}${suffix}`;
}

function withoutDates(announcements: Announcements | null): Announcements | null {
  if (!announcements) return null;
  return {
    ...announcements,
    popup: { ...announcements.popup, startsOn: "", endsOn: "" },
    launch: { ...announcements.launch, date: "" },
  };
}

export function duplicateDraftPayload(source: DraftPayload, today: string): DraftPayload {
  const base = emptyPayload(today);
  return {
    ...base,
    identity: { ...source.identity },
    calendar: { ...base.calendar, publishWindowDays: source.calendar.publishWindowDays },
    drawMode: source.drawMode,
    onePerNight: source.onePerNight,
    fillEmptyNights: source.fillEmptyNights,
    announcements: withoutDates(source.announcements),
  };
}

export type DuplicableCompetition = {
  tagline: string | null;
  theme_key: string | null;
  weekly_ranking: boolean | null;
  personal_bets: boolean | null;
  night_journal: boolean | null;
  night_journal_settings: unknown;
  publish_window_days: number | null;
  draw_mode: string | null;
};

export function duplicateCompetitionPayload(source: DuplicableCompetition, announcements: unknown, today: string): DraftPayload {
  const base = emptyPayload(today);
  const window = source.publish_window_days;
  const journalSettings = source.night_journal_settings as { autoPublish?: unknown } | null;
  return {
    ...base,
    identity: {
      tagline: source.tagline,
      themeKey: THEME_KEYS.find((key) => key === source.theme_key) ?? "default",
      weeklyRanking: source.weekly_ranking === true,
      personalBets: source.personal_bets !== false,
      nightJournal: source.night_journal === true,
      nightJournalAutoPublish: source.night_journal === true && journalSettings?.autoPublish === true,
    },
    calendar: { ...base.calendar, publishWindowDays: window && window >= 1 && window <= 366 ? window : base.calendar.publishWindowDays },
    drawMode: DRAW_MODES.find((mode): mode is DrawMode => mode === source.draw_mode) ?? base.drawMode,
    announcements: withoutDates(readAnnouncements(announcements)),
  };
}

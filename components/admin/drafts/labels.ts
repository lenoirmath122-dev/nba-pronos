import { parisDateTimeLabel } from "@/lib/dates/paris";
import type { CalendarGame } from "@/lib/drafts/schema";
import type { DraftTeam } from "@/lib/queries/admin-drafts";

/** « lun. 04/01 » */
export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

export function abbreviation(teams: DraftTeam[], id: string | null): string {
  return teams.find((t) => t.id === id)?.abbreviation ?? "?";
}

/** « DEN @ BOS · 05/01 02:00 » (heure de Paris). */
export function gameLabel(teams: DraftTeam[], game: CalendarGame): string {
  return `${abbreviation(teams, game.away)} @ ${abbreviation(teams, game.home)} · ${parisDateTimeLabel(game.date)}`;
}

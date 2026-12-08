import { parisDateTimeLabel, parisTimeLabel } from "@/lib/dates/paris";

// Liste de matchs dans le corps d'un push (fonctions pures, testables sans base).
// Une seule ligne séparée par des virgules : Android n'affiche que la première
// ligne d'une notification repliée (constaté en test le 08/12/2026). Au-delà
// de MAX_LISTED matchs, on coupe en « +N autres ».

export const MAX_LISTED = 4;

export type ListedMatch = { home: string; away: string; scheduledAt: string };

/** Matchs triés par coup d'envoi, sur une ligne : « NYK - BOS 01:00, MIA - CHI 02:00 ». */
export function formatMatchList(
  matches: ListedMatch[],
  when: "time" | "dateTime" = "time",
  max = MAX_LISTED
): string {
  const sorted = [...matches].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const label = when === "time" ? parisTimeLabel : parisDateTimeLabel;
  // Si on doit couper, « +N autres » prend la place d'un match (donc N ≥ 2).
  const shown = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const items = shown.map((m) => `${m.home} - ${m.away} ${label(m.scheduledAt)}`);
  const rest = sorted.length - shown.length;
  if (rest > 0) items.push(`+${rest} autres`);
  return items.join(", ");
}

export type ReminderKind = "MATCH_TONIGHT" | "MATCH_8H";

/** Rappel « matchs non pronostiqués » : un seul push par joueur et par fenêtre. */
export function composeMatchesReminderMessage(
  kind: ReminderKind,
  matches: ListedMatch[]
): { title: string; body: string; url: string } {
  if (matches.length === 1) {
    const m = matches[0];
    return {
      title: kind === "MATCH_8H" ? "Match ce soir" : "Match dans quelques heures",
      body: `${m.home} - ${m.away} (${parisTimeLabel(m.scheduledAt)}) : tu n'as pas encore pronostiqué.`,
      url: "/play",
    };
  }
  return {
    title:
      kind === "MATCH_8H"
        ? `${matches.length} matchs à pronostiquer ce soir`
        : `${matches.length} matchs dans quelques heures`,
    body: formatMatchList(matches, "time"),
    url: "/play",
  };
}

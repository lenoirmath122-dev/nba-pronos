import { parisDateTimeLabel, parisTimeLabel } from "@/lib/dates/paris";

// Liste de matchs dans le corps d'un push (fonctions pures, testables sans base).
// Un push affiche environ 4 lignes : au-delà de MAX_LISTED, on coupe en « +N autres ».

export const MAX_LISTED = 4;

export type ListedMatch = { home: string; away: string; scheduledAt: string };

/** Une ligne par match, triée par coup d'envoi : « NYK - BOS · 01:00 ». */
export function formatMatchList(
  matches: ListedMatch[],
  when: "time" | "dateTime" = "time",
  max = MAX_LISTED
): string {
  const sorted = [...matches].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const label = when === "time" ? parisTimeLabel : parisDateTimeLabel;
  // Si on doit couper, la ligne « +N » prend la place d'un match (donc N ≥ 2).
  const shown = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const lines = shown.map((m) => `${m.home} - ${m.away} · ${label(m.scheduledAt)}`);
  const rest = sorted.length - shown.length;
  if (rest > 0) lines.push(`+${rest} autres`);
  return lines.join("\n");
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

import { ROUND_LABELS } from "@/lib/labels/rounds";
import { formatMatchList } from "@/lib/push/matchList";

// Fonctions pures du push « nouveau match disponible » (testables sans base).

export type AnnouncedMatch = {
  id: string;
  home: string;
  away: string;
  round: string | null;
  scheduledAt: string;
};

/** 1 match : « NYK - BOS (Demi-finales) » ; N : titre « N nouveaux matchs à pronostiquer » + liste datée. */
export function composeNewMatchesMessage(matches: AnnouncedMatch[]): { title: string; body: string; url: string } {
  if (matches.length === 1) {
    const m = matches[0];
    const roundLabel = m.round ? ROUND_LABELS[m.round] : undefined;
    return {
      title: "Nouveau match disponible",
      body: `${m.home} - ${m.away}${roundLabel ? ` (${roundLabel})` : ""}`,
      url: "/play",
    };
  }
  return {
    title: `${matches.length} nouveaux matchs à pronostiquer`,
    body: formatMatchList(matches, "dateTime"),
    url: "/play",
  };
}

/** Matchs pas encore annoncés à cet utilisateur (alreadySent = ids déjà loggés). */
export function filterNotYetNotified<T extends { id: string }>(matches: T[], alreadySent: Set<string>): T[] {
  return matches.filter((m) => !alreadySent.has(m.id));
}

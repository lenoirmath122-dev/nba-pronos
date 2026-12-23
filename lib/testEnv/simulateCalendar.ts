import "server-only";
import type { FetchDay } from "@/lib/drafts/rules";
import type { CalendarGame } from "@/lib/drafts/schema";

// Version de test : aucun appel à Highlightly. Calendrier inventé mais stable
// (mêmes matchs à chaque lecture d'un même jour), une équipe au plus par soir.

export function simulatedCalendar(teamIds: readonly string[]): FetchDay {
  return async (day) => {
    const dayNumber = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
    const count = 3 + (dayNumber % 5);
    const games: CalendarGame[] = [];
    for (let i = 0; i < count && (i + 1) * 2 <= teamIds.length; i++) {
      const home = teamIds[(dayNumber * 7 + 2 * i) % teamIds.length];
      const away = teamIds[(dayNumber * 7 + 2 * i + 1) % teamIds.length];
      games.push({
        ref: String(9_000_000_000 + dayNumber * 100 + i),
        // Soirée à New York : après minuit UTC, le lendemain.
        date: new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000 + i * 30 * 60_000).toISOString(),
        home,
        away,
      });
    }
    return { games, requestsRemaining: 1000 };
  };
}

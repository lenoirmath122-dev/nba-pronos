import "server-only";
import type { FetchDay } from "@/lib/drafts/rules";
import type { CalendarGame } from "@/lib/drafts/schema";

// Version de test : aucun appel à Highlightly. Calendrier inventé mais stable
// (mêmes matchs à chaque lecture d'un même jour), une équipe au plus par soir.
// `teamIds` : une conférence puis l'autre. Un soir de 4 matchs en a 2 par
// conférence, comme des quarts de NBA Cup (détection testable).

export function simulatedCalendar(teamIds: readonly string[]): FetchDay {
  return async (day) => {
    const dayNumber = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
    const count = 3 + (dayNumber % 5);
    const games: CalendarGame[] = [];
    for (let i = 0; i < count && (i + 1) * 2 <= teamIds.length; i++) {
      const half = Math.floor(teamIds.length / 2);
      const slot =
        count === 4 && half >= 4
          ? (side: number) => Math.floor(i / 2) * half + ((dayNumber * 7 + 2 * (i % 2) + side) % half)
          : (side: number) => (dayNumber * 7 + 2 * i + side) % teamIds.length;
      const home = teamIds[slot(0)];
      const away = teamIds[slot(1)];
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

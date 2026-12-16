// Recherche, filtres et tri de /admin/players (CHANTIER_REFONTE_ADMIN, lot 4).
// Fonctions pures, appliquées dans le navigateur sur la liste déjà chargée.

const DAY_MS = 24 * 60 * 60 * 1000;

export type FilterablePlayer = {
  pseudo: string;
  email: string | null;
  role: "PLAYER" | "ADMIN";
  status: "ACTIVE" | "DISABLED" | "PENDING";
  isTest: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  tutorialSeenAt: string | null;
  lastPronoAt: string | null;
  pronoCount: number;
  betCount: number;
  pushDevices: number;
  /** null : aucun match à venir. */
  onNextMatch: boolean | null;
};

export type PlayerFilter = "new24h" | "new7d" | "noPush" | "neverOpened" | "noNextProno" | "inactive7d";

export const PLAYER_FILTERS: { value: PlayerFilter; label: string }[] = [
  { value: "new24h", label: "Nouveaux 24 h" },
  { value: "new7d", label: "Nouveaux 7 j" },
  { value: "noPush", label: "Sans notifs" },
  { value: "neverOpened", label: "Jamais ouvert" },
  { value: "noNextProno", label: "Sans prono au prochain match" },
  { value: "inactive7d", label: "Inactifs 7 j" },
];

export type PlayerSort = "signup" | "pseudo";

/** A ouvert l'appli. Avant `last_seen_at`, on se rabat sur le tutoriel vu ou
 *  une première action. */
export function hasOpened(p: FilterablePlayer): boolean {
  return Boolean(p.lastSeenAt || p.tutorialSeenAt) || p.pronoCount > 0 || p.betCount > 0;
}

export function isActivated(p: FilterablePlayer): boolean {
  return p.pushDevices > 0 && hasOpened(p);
}

function lastActivityMs(p: FilterablePlayer): number {
  return Math.max(
    ...[p.createdAt, p.lastSeenAt, p.lastPronoAt].map((d) => (d ? Date.parse(d) : 0))
  );
}

export function matchesFilter(p: FilterablePlayer, filter: PlayerFilter, nowMs: number): boolean {
  switch (filter) {
    case "new24h":
      return nowMs - Date.parse(p.createdAt) <= DAY_MS;
    case "new7d":
      return nowMs - Date.parse(p.createdAt) <= 7 * DAY_MS;
    case "noPush":
      return p.pushDevices === 0;
    case "neverOpened":
      return !hasOpened(p);
    case "noNextProno":
      return p.onNextMatch === false;
    case "inactive7d":
      return nowMs - lastActivityMs(p) > 7 * DAY_MS;
  }
}

/** Les filtres se cumulent et ne portent que sur les joueurs actifs (ni admins
 *  ni comptes désactivés) ; la recherche seule porte sur tout le monde. */
export function filterPlayers<T extends FilterablePlayer>(
  players: T[],
  options: { query: string; filters: PlayerFilter[]; showTest: boolean; sort: PlayerSort; nowMs: number }
): T[] {
  const query = options.query.trim().toLocaleLowerCase("fr");
  const result = players.filter((p) => {
    if (p.isTest && !options.showTest) return false;
    if (query && !p.pseudo.toLocaleLowerCase("fr").includes(query) && !p.email?.toLocaleLowerCase("fr").includes(query)) {
      return false;
    }
    if (options.filters.length > 0 && (p.role !== "PLAYER" || p.status !== "ACTIVE")) return false;
    return options.filters.every((f) => matchesFilter(p, f, options.nowMs));
  });
  return result.sort((a, b) =>
    options.sort === "pseudo" ? a.pseudo.localeCompare(b.pseudo, "fr") : b.createdAt.localeCompare(a.createdAt)
  );
}

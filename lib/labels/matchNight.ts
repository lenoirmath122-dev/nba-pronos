// Titres d'une nuit de matchs sur Jouer. `key` = jour de New York, celui de la
// soirée NBA : un match à 21 h et un autre à 1 h (heure de Paris) sont de la
// même nuit, alors que leur date de Paris diffère. Pur, sans fuseau à lire :
// tout part de la clé.

const DAY_MS = 86_400_000;

const noon = (key: string) => Date.parse(`${key}T12:00:00Z`);

export function nextDayKey(key: string): string {
  return new Date(noon(key) + DAY_MS).toISOString().slice(0, 10);
}

function part(key: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...options }).format(new Date(noon(key)));
}

function shortDay(key: string, withMonth: boolean): string {
  const day = Number(key.slice(8));
  const text = `${part(key, { weekday: "short" })} ${day === 1 ? "1er" : day}`;
  return withMonth ? `${text} ${part(key, { month: "short" })}` : text;
}

/** « Nuit du sam. 27 au dim. 28 » ; les mois sont écrits quand la nuit en change. */
export function nightTitle(key: string): string {
  const next = nextDayKey(key);
  const crossesMonth = key.slice(0, 7) !== next.slice(0, 7);
  return `Nuit du ${shortDay(key, crossesMonth)} au ${shortDay(next, crossesMonth)}`;
}

/** « Nuit du 27 au 28 » : ligne collée en haut, où l'affiche prend la place des jours. */
export function nightShortTitle(key: string): string {
  const day = (k: string) => (k.endsWith("-01") ? "1er" : String(Number(k.slice(8))));
  return `Nuit du ${day(key)} au ${day(nextDayKey(key))}`;
}

/** Petite ligne au-dessus du titre : « Ce soir », « Demain soir », sinon le mois
 *  (un « dim. 20 » seul est ambigu quand un match est créé loin à l'avance). */
export function nightHint(key: string, todayKey: string): string {
  if (key === todayKey) return "Ce soir";
  if (key === nextDayKey(todayKey)) return "Demain soir";
  const month = part(key, { month: "long", year: "numeric" });
  return month.charAt(0).toUpperCase() + month.slice(1);
}

/** Rang de la journée dans un Match du jour : « Jour 4 », « Christmas Day ». */
export function dailyRankLabel(key: string, matchDays: string[]): string | null {
  if (key.endsWith("-12-25")) return "Christmas Day";
  const index = [...new Set(matchDays)].sort().indexOf(key);
  return index < 0 ? null : `Jour ${index + 1}`;
}

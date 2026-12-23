import { parisDateKey } from "@/lib/dates/paris";

// Mise en forme de l'onglet Historique (mes pronos de match terminés). Pur :
// la lecture est dans lib/queries/myPronos.ts. Les points viennent de la base
// (points_awarded), jamais recalculés ici.

export const MY_PRONOS_PAGE = 20;
export const MY_PRONOS_MAX = 500;

export type MyProno = {
  matchId: string;
  scheduledAt: string;
  competitionName: string;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
  predictedWinner: string;
  predictedMargin: number;
  /** null : match terminé mais pas encore noté. */
  points: number | null;
};

export type MyPronoDay = { key: string; label: string; total: number | null; pronos: MyProno[] };

export function parseShownCount(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < MY_PRONOS_PAGE) return MY_PRONOS_PAGE;
  return Math.min(n, MY_PRONOS_MAX);
}

/** Vrai / faux selon le score final ; null si le score manque. */
export function isWinnerRight(p: MyProno): boolean | null {
  if (p.homeScore === null || p.awayScore === null || p.homeScore === p.awayScore) return null;
  return p.predictedWinner === (p.homeScore > p.awayScore ? p.home : p.away);
}

const DAY_LABEL = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** Coupe après `count` pronos sans jamais couper un jour (son total resterait faux).
 *  `rows` est trié du plus récent au plus ancien. */
export function cutAtDayBoundary(rows: MyProno[], count: number): { rows: MyProno[]; hasMore: boolean } {
  if (rows.length <= count) return { rows, hasMore: false };
  const dayOf = (p: MyProno) => parisDateKey(Date.parse(p.scheduledAt));
  let end = count;
  while (end < rows.length && dayOf(rows[end]) === dayOf(rows[end - 1])) end += 1;
  return { rows: rows.slice(0, end), hasMore: end < rows.length };
}

export function groupPronosByDay(rows: MyProno[]): MyPronoDay[] {
  const days: MyPronoDay[] = [];
  for (const p of rows) {
    const ms = Date.parse(p.scheduledAt);
    const key = `${parisDateKey(ms)}|${p.competitionName}`;
    let day = days[days.length - 1];
    if (!day || day.key !== key) {
      day = { key, label: DAY_LABEL.format(new Date(ms)), total: null, pronos: [] };
      days.push(day);
    }
    day.pronos.push(p);
    if (p.points !== null) day.total = (day.total ?? 0) + p.points;
  }
  return days;
}

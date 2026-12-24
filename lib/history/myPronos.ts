import { parisDateKey } from "@/lib/dates/paris";
import { addDays, recapBoundaryIso } from "@/lib/recaps/period";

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
  /** null : pas de prono sur le score, seulement un prono perso sur ce match. */
  predictedWinner: string | null;
  predictedMargin: number | null;
  /** null : match terminé mais pas encore noté. */
  points: number | null;
  /** Mon prono perso sur ce match ; `points` null = pas encore résolu. */
  bonus?: { points: number | null }[];
};

/** Bonus de compétition (Combo de Noël), rattaché à sa nuit par `createdAt`. */
export type MyCompetitionBonus = { competitionName: string; label: string; points: number; createdAt: string };

export type MyPronoDay = {
  key: string;
  label: string;
  total: number | null;
  matchPoints: number;
  bonusPoints: number;
  /** Vrai dès qu'un prono perso de ce jour est résolu (détail à montrer). */
  hasResolvedBonus: boolean;
  extras: { label: string; points: number }[];
  pronos: MyProno[];
};

/** La « nuit » d'un instant, même frontière que le journal de la nuit : de 9h à
 *  9h (Paris), nommée par le jour de la soirée. */
export function nightKey(iso: string): string {
  const ms = Date.parse(iso);
  const day = parisDateKey(ms);
  return ms < Date.parse(recapBoundaryIso(day)) ? addDays(day, -1) : day;
}

export function parseShownCount(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < MY_PRONOS_PAGE) return MY_PRONOS_PAGE;
  return Math.min(n, MY_PRONOS_MAX);
}

/** Vrai / faux selon le score final ; null si le score ou le prono manque. */
export function isWinnerRight(p: MyProno): boolean | null {
  if (p.predictedWinner === null) return null;
  if (p.homeScore === null || p.awayScore === null || p.homeScore === p.awayScore) return null;
  return p.predictedWinner === (p.homeScore > p.awayScore ? p.home : p.away);
}

const DAY_LABEL = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** Coupe après `count` pronos sans jamais couper un jour (son total resterait faux).
 *  `rows` est trié du plus récent au plus ancien. */
export function cutAtDayBoundary(rows: MyProno[], count: number): { rows: MyProno[]; hasMore: boolean } {
  if (rows.length <= count) return { rows, hasMore: false };
  const dayOf = (p: MyProno) => nightKey(p.scheduledAt);
  let end = count;
  while (end < rows.length && dayOf(rows[end]) === dayOf(rows[end - 1])) end += 1;
  return { rows: rows.slice(0, end), hasMore: end < rows.length };
}

export function groupPronosByDay(rows: MyProno[], competitionBonuses: MyCompetitionBonus[] = []): MyPronoDay[] {
  const days: (MyPronoDay & { night: string; competitionName: string })[] = [];
  const add = (day: MyPronoDay, points: number) => {
    day.total = (day.total ?? 0) + points;
  };
  for (const p of rows) {
    const night = nightKey(p.scheduledAt);
    const key = `${night}|${p.competitionName}`;
    let day = days[days.length - 1];
    if (!day || day.key !== key) {
      day = {
        key,
        night,
        competitionName: p.competitionName,
        label: DAY_LABEL.format(new Date(`${night}T12:00:00Z`)),
        total: null,
        matchPoints: 0,
        bonusPoints: 0,
        hasResolvedBonus: false,
        extras: [],
        pronos: [],
      };
      days.push(day);
    }
    day.pronos.push(p);
    if (p.points !== null) {
      day.matchPoints += p.points;
      add(day, p.points);
    }
    for (const bonus of p.bonus ?? []) {
      if (bonus.points === null) continue;
      day.hasResolvedBonus = true;
      day.bonusPoints += bonus.points;
      add(day, bonus.points);
    }
  }
  for (const extra of competitionBonuses) {
    const night = nightKey(extra.createdAt);
    // Calculé plus tard (bouton admin) : la dernière journée jouée avant.
    const day = days.find((d) => d.competitionName === extra.competitionName && d.night <= night);
    if (!day) continue;
    day.extras.push({ label: extra.label, points: extra.points });
    add(day, extra.points);
  }
  return days;
}

import { addDays, isoWeekday } from "@/lib/recaps/period";
import { weekEndFor } from "@/lib/weekly/standings";

// Repères de dates d'une semaine habillée. Même découpage que le classement
// hebdo : lundi 9h Paris -> lundi 9h Paris, repérée par le lundi qui la CLÔT.

export function currentWeekEndDate(nowMs: number): string {
  return addDays(weekEndFor(nowMs), 7);
}

function dayMonth(dateKey: string, withMonth: boolean): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: withMonth ? "short" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${dateKey}T12:00:00.000Z`));
}

/** « 28 déc. – 3 janv. » / « 4 – 10 janv. » : du lundi au dimanche. */
export function weekRangeLabel(weekEndDate: string): string {
  const first = addDays(weekEndDate, -7);
  const last = addDays(weekEndDate, -1);
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  return `${dayMonth(first, !sameMonth)} – ${dayMonth(last, true)}`;
}

/** Semaine de la NUIT d'une édition du Journal : le premier lundi à partir de
 *  la parution (l'édition du lundi matin clôt la semaine qui s'achève). */
export function journalWeekEndDate(recapDate: string): string {
  return addDays(recapDate, (8 - isoWeekday(recapDate)) % 7);
}

/** Nuits (jour NY, ordre chronologique) qui ouvrent une nouvelle semaine dans
 *  une liste de matchs -> lundi qui clôt cette semaine. La semaine en cours,
 *  déjà annoncée par le bandeau, n'en fait pas partie. */
export function weekStarts(nightKeys: string[], nowMs: number = Date.now()): Map<string, string> {
  const starts = new Map<string, string>();
  let previous = currentWeekEndDate(nowMs);
  for (const key of nightKeys) {
    const week = journalWeekEndDate(addDays(key, 1)); // la nuit de dimanche à lundi clôt sa semaine
    if (week > previous) {
      starts.set(key, week);
      previous = week;
    }
  }
  return starts;
}

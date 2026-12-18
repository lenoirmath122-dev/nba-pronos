import { parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";

// Fenêtres des récaps (p3-10). Un récap porte un jour Europe/Paris et
// couvre ce qui s'est passé jusqu'à 9h ce jour-là : le journalier depuis la
// veille 9h, l'hebdo depuis le lundi précédent 9h. 9h = fin de la nuit,
// avancée d'une heure le 18/12/2026 (10h avant) : les matchs NBA finissent vers
// 7h et les résultats arrivent en continu (poller VM toutes les 2 min la nuit).
//
// Module pur (aucun accès base), partagé par l'Accueil et le job d'envoi.

export const RECAP_HOUR = 9;
/** Heure d'envoi du push (Paris) : 10h depuis le 18/12/2026 (11h avant). Le
 *  Journal de la nuit est généré à RECAP_HOUR (9h), relu et publié par l'admin
 *  avant l'envoi. La fenêtre du récap reste bornée à RECAP_HOUR (9h), alignée
 *  sur le snapshot quotidien du classement. */
export const RECAP_SEND_HOUR = 10;

export type RecapKind = "DAILY" | "WEEKLY";

export type RecapPeriod = {
  kind: RecapKind;
  /** Jour du récap, "YYYY-MM-DD" (Europe/Paris). */
  recapDate: string;
  startIso: string;
  /** Fin réelle de la fenêtre : 9h le jour du récap, ou maintenant si la
   *  nuit est encore en cours (récap journalier lu sur l'Accueil avant 9h). */
  endIso: string;
  /** Vrai tant que 9h n'est pas passée : le récap se remplit encore. */
  inProgress: boolean;
  /** Les classements de référence sont les snapshots quotidiens (figés à 9h Paris)
   *  STRICTEMENT antérieurs à ce jour : le plus récent d'entre eux sert de
   *  point de départ pour les points gagnés et l'évolution du rang. */
  baselineBefore: string;
};

/** "YYYY-MM-DD" décalé de `days` jours (arithmétique de calendrier pure). */
export function addDays(dateKey: string, days: number): string {
  const ms = Date.parse(`${dateKey}T12:00:00.000Z`) + days * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** 1 = lundi ... 7 = dimanche. */
export function isoWeekday(dateKey: string): number {
  const day = new Date(`${dateKey}T12:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Instant UTC de 9h (Paris) le jour donné, été comme hiver. */
export function recapBoundaryIso(dateKey: string): string {
  return parisLocalToUtcIso(`${dateKey}T${String(RECAP_HOUR).padStart(2, "0")}:00`);
}

/** Instant UTC de l'envoi du push (RECAP_SEND_HOUR, Paris) le jour donné. */
export function recapSendIso(dateKey: string): string {
  return parisLocalToUtcIso(`${dateKey}T${String(RECAP_SEND_HOUR).padStart(2, "0")}:00`);
}

/** Le récap hebdo part le lundi, à la place du journalier. Quand le classement
 *  hebdo est actif (`weeklyAutoSend: false`), le hebdo part à la main (bouton
 *  admin) : le lundi reste un jour journalier ordinaire. */
export function recapKindFor(recapDate: string, options: { weeklyAutoSend?: boolean } = {}): RecapKind {
  const weeklyAutoSend = options.weeklyAutoSend ?? true;
  return weeklyAutoSend && isoWeekday(recapDate) === 1 ? "WEEKLY" : "DAILY";
}

/** Récap journalier du jour : la nuit en cours avant 9h, la nuit passée
 *  ensuite (jusqu'au lendemain 9h). */
export function dailyPeriod(nowMs: number): RecapPeriod {
  const recapDate = parisDateKey(nowMs);
  const boundaryMs = Date.parse(recapBoundaryIso(recapDate));
  const inProgress = nowMs < boundaryMs;
  return {
    kind: "DAILY",
    recapDate,
    startIso: recapBoundaryIso(addDays(recapDate, -1)),
    endIso: new Date(inProgress ? nowMs : boundaryMs).toISOString(),
    inProgress,
    baselineBefore: recapDate,
  };
}

/** Récap hebdo de `recapDate` (un lundi) : du lundi précédent 9h au lundi
 *  9h, comparé au classement d'il y a 7 jours. */
export function weeklyPeriod(recapDate: string): RecapPeriod {
  const weekStart = addDays(recapDate, -7);
  return {
    kind: "WEEKLY",
    recapDate,
    startIso: recapBoundaryIso(weekStart),
    endIso: recapBoundaryIso(recapDate),
    inProgress: false,
    baselineBefore: addDays(weekStart, 1),
  };
}

/** Le hebdo reste affiché sur l'Accueil du lundi 9h au mardi 9h, au-dessus
 *  du journalier. Null le reste de la semaine. */
export function visibleWeeklyPeriod(nowMs: number): RecapPeriod | null {
  const today = parisDateKey(nowMs);
  const lastSent = nowMs >= Date.parse(recapBoundaryIso(today)) ? today : addDays(today, -1);
  return isoWeekday(lastSent) === 1 ? weeklyPeriod(lastSent) : null;
}

/** Nuit passée du fil Actualité (13/11/2026) : fenêtre complète, de la veille
 *  9h au jour `recapDate` 9h, jamais « en cours ». */
export function pastDailyPeriod(recapDate: string): RecapPeriod {
  return {
    kind: "DAILY",
    recapDate,
    startIso: recapBoundaryIso(addDays(recapDate, -1)),
    endIso: recapBoundaryIso(recapDate),
    inProgress: false,
    baselineBefore: recapDate,
  };
}

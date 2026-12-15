import { addDays } from "@/lib/recaps/period";
import { parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";

// Horaires des e-mails de jeu, tous en Europe/Paris (chantier NOTIFS_EMAIL).
// Module pur : testé sans base. Le planificateur passe toutes les 15 minutes ;
// la fenêtre de 45 minutes laisse trois passages pour rattraper un retard.
//
// Deadline d'un prono = coup d'envoi du match (`scheduled_at`) : la RLS
// `match_is_locked` et `savePrediction` refusent toute écriture dès
// `scheduled_at <= now`.

export const REMINDER_EVENING_HOUR = 20;
/** Deadline strictement après cette heure Paris : rappel à 20h, sinon deadline − 3h. */
export const REMINDER_LATE_DEADLINE_HOUR = 21;
export const REMINDER_LEAD_MS = 3 * 60 * 60 * 1000;
export const REMINDER_WINDOW_MS = 45 * 60 * 1000;
/** Une deadline avant cette heure (après minuit) se rappelle la veille à 20h. */
const AFTER_MIDNIGHT_BEFORE_HOUR = 6;

export const RESULT_FIRST_HOUR = 9;
export const RESULT_LAST_HOUR = 12; // exclu

function parisHourMinute(ms: number): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { hour: get("hour"), minute: get("minute") };
}

function parisAt(dateKey: string, hour: number): number {
  return Date.parse(parisLocalToUtcIso(`${dateKey}T${String(hour).padStart(2, "0")}:00`));
}

/** Instant cible du rappel pour une deadline donnée. */
export function reminderTargetMs(deadlineMs: number): number {
  const { hour, minute } = parisHourMinute(deadlineMs);
  const dateKey = parisDateKey(deadlineMs);
  if (hour < AFTER_MIDNIGHT_BEFORE_HOUR) return parisAt(addDays(dateKey, -1), REMINDER_EVENING_HOUR);
  const afterNinePm = hour > REMINDER_LATE_DEADLINE_HOUR || (hour === REMINDER_LATE_DEADLINE_HOUR && minute > 0);
  if (afterNinePm) return parisAt(dateKey, REMINDER_EVENING_HOUR);
  return deadlineMs - REMINDER_LEAD_MS;
}

/** Envoi si `cible ≤ now < min(cible + 45 min, deadline)` ; jamais de rappel en retard. */
export function isReminderDue(deadlineMs: number, nowMs: number): boolean {
  const target = reminderTargetMs(deadlineMs);
  return nowMs >= target && nowMs < Math.min(target + REMINDER_WINDOW_MS, deadlineMs);
}

/** Fenêtre d'envoi du résultat du matin : de 9h à 12h Paris (exclu). */
export function isResultWindow(nowMs: number): boolean {
  const { hour } = parisHourMinute(nowMs);
  return hour >= RESULT_FIRST_HOUR && hour < RESULT_LAST_HOUR;
}

// Calculs purs de /admin/stats (CHANTIER_REFONTE_ADMIN, lot 5). Les jours sont
// des jours calendaires Europe/Paris.

import { parisDateKey, parisDayBoundsUtc } from "@/lib/dates/paris";

const DAY_MS = 24 * 60 * 60 * 1000;
const EFFECT_WINDOW_MS = 2 * 60 * 60 * 1000;

export const STATS_PERIODS = [
  { value: "today", label: "Aujourd'hui" },
  { value: "7", label: "7 jours" },
  { value: "30", label: "30 jours" },
  { value: "comp", label: "Compétition" },
] as const;

export type StatsPeriod = (typeof STATS_PERIODS)[number]["value"];

export function parsePeriod(value: string | undefined): StatsPeriod {
  return STATS_PERIODS.find((p) => p.value === value)?.value ?? "7";
}

/** Début de la période : minuit à Paris, N-1 jours avant aujourd'hui. */
export function periodStartIso(period: StatsPeriod, nowMs: number, competitionStartIso: string | null): string {
  if (period === "comp" && competitionStartIso) return competitionStartIso;
  const days = period === "today" ? 1 : period === "30" || period === "comp" ? 30 : 7;
  const noonToday = Date.parse(`${parisDateKey(nowMs)}T12:00:00.000Z`);
  const firstDay = new Date(noonToday - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  return parisDayBoundsUtc(firstDay).startIso;
}

/** Nombre d'instants par jour, du plus récent au plus ancien. */
export function countByDay(series: Record<"pronos" | "bets", (string | null)[]>): { day: string; pronos: number; bets: number }[] {
  const days = new Map<string, { day: string; pronos: number; bets: number }>();
  for (const key of ["pronos", "bets"] as const) {
    for (const iso of series[key]) {
      if (!iso) continue;
      const day = parisDateKey(Date.parse(iso));
      const row = days.get(day) ?? { day, pronos: 0, bets: 0 };
      row[key]++;
      days.set(day, row);
    }
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}

export type ReminderSend = { group: string; label: string; userId: string; sentAt: string };
export type TimedProno = { userId: string; validatedAt: string; tipoffAt: string };
export type ReminderEffect = { group: string; label: string; sentAt: string; recipients: number; players: number; pronos: number };

/** Pour chaque envoi : pronos validés par ses destinataires dans les 2 h qui
 *  suivent, et avant le coup d'envoi du match. Corrélation, pas causalité. */
export function reminderEffects(sends: ReminderSend[], pronos: TimedProno[]): ReminderEffect[] {
  const groups = new Map<string, { label: string; sentAt: number; users: Map<string, number> }>();
  for (const send of sends) {
    const at = Date.parse(send.sentAt);
    const group = groups.get(send.group) ?? { label: send.label, sentAt: at, users: new Map<string, number>() };
    group.sentAt = Math.min(group.sentAt, at);
    group.users.set(send.userId, Math.min(group.users.get(send.userId) ?? at, at));
    groups.set(send.group, group);
  }
  const byUser = new Map<string, TimedProno[]>();
  for (const prono of pronos) byUser.set(prono.userId, [...(byUser.get(prono.userId) ?? []), prono]);

  return [...groups.entries()]
    .map(([key, group]) => {
      let players = 0;
      let count = 0;
      for (const [userId, sentAt] of group.users) {
        const hits = (byUser.get(userId) ?? []).filter((p) => {
          const at = Date.parse(p.validatedAt);
          return at >= sentAt && at <= sentAt + EFFECT_WINDOW_MS && at < Date.parse(p.tipoffAt);
        }).length;
        if (hits > 0) players++;
        count += hits;
      }
      return {
        group: key,
        label: group.label,
        sentAt: new Date(group.sentAt).toISOString(),
        recipients: group.users.size,
        players,
        pronos: count,
      };
    })
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

export type SourceEvent = {
  visitor_id: string;
  event: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
};

/** Sources des comptes créés : premier UTM connu du même visiteur. Agrégat
 *  seulement, jamais rattaché à un joueur. `events` trié par date croissante. */
export function signupSources(events: SourceEvent[], createdSinceIds: Set<string>): { source: string; count: number }[] {
  const sourceByVisitor = new Map<string, string>();
  for (const e of events) {
    if (!e.utm_source || sourceByVisitor.has(e.visitor_id)) continue;
    sourceByVisitor.set(e.visitor_id, [e.utm_source, e.utm_medium, e.utm_campaign].filter(Boolean).join(" / "));
  }
  const counts = new Map<string, number>();
  for (const visitor of createdSinceIds) {
    const source = sourceByVisitor.get(visitor) ?? "Sans source (accès direct)";
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  return [...counts.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count);
}

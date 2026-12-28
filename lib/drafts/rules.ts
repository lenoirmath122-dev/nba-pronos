import { checkAnnouncements } from "@/lib/announcements/content";
import { plural } from "@/lib/labels/plural";
import { daysBetween, makeRng } from "@/lib/dailyMatch/draw";
import { addDays } from "@/lib/recaps/period";
import { journalWeekEndDate, weekRangeLabel } from "@/lib/weeklyTheme/week";
import type { CompetitionType } from "@/lib/competitions/types";
import type { CalendarGame, DraftPayload, DrawMode, Pick, ScheduleChange } from "./schema";

// Règles pures de la création d'une compétition (testées dans rules.test.ts) :
// semaines, choix automatique des matchs, liste des manques, relecture des
// horaires, chargement du calendrier sous quota.

/** Durée indicative des Playoffs, pour la date de fin écrite en base. */
export const PLAYOFFS_DURATION_DAYS = 70;
/** Apparition écrite pour Cup et Playoffs (elle ne sert qu'au Match du jour). */
export const BRACKET_PUBLISH_WINDOW_DAYS = 4;
export const MAX_COMPETITION_DAYS = 250;
/** Jours de calendrier NBA lus par appel au serveur (une requête par jour). */
export const DAYS_PER_LOAD = 7;

/** Lundi qui clôt la semaine d'un jour NY. La nuit du dimanche au lundi (jour
 *  NY = dimanche) appartient à la semaine qui se termine. */
export function weekEndOfDay(nyDay: string): string {
  return journalWeekEndDate(addDays(nyDay, 1));
}

export type DraftWeekRange = {
  weekEndDate: string;
  /** Jours de la compétition dans cette semaine. */
  days: string[];
  incomplete: boolean;
};

export function competitionDays(payload: DraftPayload): string[] {
  const { startsOn, endsOn } = payload.calendar;
  if (!startsOn || !endsOn || endsOn < startsOn) return [];
  const days = daysBetween(startsOn, endsOn);
  return days.length > MAX_COMPETITION_DAYS ? days.slice(0, MAX_COMPETITION_DAYS) : days;
}

export function draftWeekRanges(payload: DraftPayload): DraftWeekRange[] {
  const byWeek = new Map<string, string[]>();
  for (const day of competitionDays(payload)) {
    const week = weekEndOfDay(day);
    byWeek.set(week, [...(byWeek.get(week) ?? []), day]);
  }
  return [...byWeek].map(([weekEndDate, days]) => ({ weekEndDate, days, incomplete: days.length < 7 }));
}

/** Dates écrites en base pour Cup et Playoffs, d'après ce que l'admin a saisi. */
export function deriveCalendar(type: CompetitionType, payload: DraftPayload, today: string): DraftPayload["calendar"] {
  const calendar = payload.calendar;
  if (type === "DAILY_MATCH") return calendar;
  const bracket = { offDays: [], publishFrom: today, publishWindowDays: BRACKET_PUBLISH_WINDOW_DAYS };
  if (type === "PLAYOFFS") {
    const startsOn = calendar.startsOn;
    return { ...calendar, ...bracket, endsOn: startsOn ? addDays(startsOn, PLAYOFFS_DURATION_DAYS) : null };
  }
  const windows = calendar.roundWindows;
  const all = windows ? [...windows.CUP_QUARTERS, ...windows.CUP_SEMIS, ...windows.CUP_FINAL].sort() : [];
  return { ...calendar, ...bracket, startsOn: all[0] ?? null, endsOn: all.at(-1) ?? null };
}

// ----------------------------------------------------------- choix automatique

function pickRandom(games: CalendarGame[], seed: string): CalendarGame | undefined {
  const sorted = [...games].sort((a, b) => a.ref.localeCompare(b.ref));
  return sorted[Math.floor(makeRng(seed)() * sorted.length)];
}

export function weekMode(payload: DraftPayload, weekEndDate: string): DrawMode {
  return payload.weeks.find((w) => w.weekEndDate === weekEndDate)?.drawMode ?? payload.drawMode;
}

/** Soirs laissés vides dans une semaine « à la main » alors que la compétition
 *  tire au sort : au lancement ils deviennent des jours sans match. */
export function manualEmptyNights(payload: DraftPayload): string[] {
  if (payload.drawMode === "MANUAL") return [];
  const filled = new Set(payload.picks.map((p) => p.day));
  return competitionDays(payload).filter((d) => !filled.has(d) && weekMode(payload, weekEndOfDay(d)) === "MANUAL");
}

/** Recalcule la proposition. Les choix à la main sont gardés, les matchs retirés
 *  à la main ne reviennent pas, et un jour sans calendrier chargé ou « à la
 *  main » reste tel quel. */
export function autoPick(input: {
  payload: DraftPayload;
  /** abréviation -> id d'équipe */
  teamIdByAbbreviation: ReadonlyMap<string, string>;
  /** Matchs déjà rattachés à une compétition. */
  usedRefs: ReadonlySet<string>;
  seed: string;
}): Pick[] {
  const { payload, usedRefs, seed } = input;
  const excluded = new Set(payload.excluded);
  const offDays = new Set(payload.calendar.offDays);
  const result: Pick[] = [];
  const days = new Set(competitionDays(payload));
  // Hors de la période : seuls les choix faits à la main sont conservés (le
  // contrôle avant lancement les signale).
  result.push(...payload.picks.filter((p) => !days.has(p.day) && p.manual));

  for (const day of days) {
    const current = payload.picks.filter((p) => p.day === day);
    if (offDays.has(day)) {
      result.push(...current.filter((p) => p.manual));
      continue;
    }
    const week = weekEndOfDay(day);
    const mode = weekMode(payload, week);
    const games = payload.calendarDays[day];
    if (mode === "MANUAL" || !games) {
      result.push(...current);
      continue;
    }
    const manual = current.filter((p) => p.manual);
    const busy = new Set(manual.flatMap((p) => [p.home, p.away]));
    const free = games.filter(
      (g) => !usedRefs.has(g.ref) && !excluded.has(g.ref) && !busy.has(g.home) && !busy.has(g.away),
    );
    let chosen: CalendarGame[] = [];
    if (mode === "RANDOM") {
      if (manual.length === 0) chosen = [pickRandom(free, `${seed}:${day}`)].filter((g) => g !== undefined);
    } else {
      const teams = new Set(
        (payload.weeks.find((w) => w.weekEndDate === week)?.teams ?? [])
          .map((abbreviation) => input.teamIdByAbbreviation.get(abbreviation))
          .filter((id): id is string => id !== undefined),
      );
      const themed = free.filter((g) => teams.has(g.home) || teams.has(g.away));
      if (!payload.onePerNight) chosen = themed;
      else if (manual.length === 0) {
        const duels = themed.filter((g) => teams.has(g.home) && teams.has(g.away));
        chosen = [pickRandom(duels.length > 0 ? duels : themed, `${seed}:${day}`)].filter((g) => g !== undefined);
      }
      // Soir où aucune équipe de la semaine ne joue.
      const themedToday = games.some((g) => teams.has(g.home) || teams.has(g.away));
      if (chosen.length === 0 && manual.length === 0 && !themedToday && payload.fillEmptyNights) {
        chosen = [pickRandom(free, `${seed}:${day}`)].filter((g) => g !== undefined);
      }
    }
    result.push(...manual, ...chosen.map((g) => ({ ...g, day, manual: false })));
  }
  return sortPicks(result);
}

export function sortPicks(picks: Pick[]): Pick[] {
  return [...picks].sort((a, b) => a.day.localeCompare(b.day) || a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
}

export type PickState = { picks: Pick[]; excluded: string[] };

/** Coche ou décoche un match à la main. */
export function togglePick(
  payload: PickState,
  day: string,
  game: CalendarGame,
  on: boolean,
): PickState {
  const picks = payload.picks.filter((p) => p.ref !== game.ref);
  const excluded = payload.excluded.filter((r) => r !== game.ref);
  if (on) picks.push({ ...game, day, manual: true });
  else excluded.push(game.ref);
  return { picks: sortPicks(picks), excluded };
}

/** « Prendre tous ses matchs » : tous les matchs chargés d'une équipe. */
export function pickTeamGames(payload: DraftPayload, teamId: string, usedRefs: ReadonlySet<string>): PickState {
  let state: PickState = { picks: payload.picks, excluded: payload.excluded };
  const offDays = new Set(payload.calendar.offDays);
  for (const day of competitionDays(payload)) {
    if (offDays.has(day)) continue;
    for (const game of payload.calendarDays[day] ?? []) {
      if ((game.home === teamId || game.away === teamId) && !usedRefs.has(game.ref)) {
        state = togglePick(state, day, game, true);
      }
    }
  }
  return state;
}

// ------------------------------------------------------------------- manques

export type Missing = { blocking: string[]; warnings: string[] };

const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

function listDays(days: string[]): string {
  const shown = days.slice(0, 6).map(dayLabel).join(", ");
  return days.length > 6 ? `${shown} et ${days.length - 6} autres` : shown;
}

export function missingItems(input: {
  type: CompetitionType;
  name: string;
  payload: DraftPayload;
  today: string;
  nowMs: number;
  usedRefs: ReadonlySet<string>;
  activeCompetitionName: string | null;
}): Missing {
  const { type, payload, today, nowMs, usedRefs } = input;
  const calendar = deriveCalendar(type, payload, today);
  const blocking: string[] = [];
  const warnings: string[] = [];

  if (!input.name.trim()) blocking.push("Le nom est obligatoire.");
  if (input.activeCompetitionName) {
    blocking.push(`« ${input.activeCompetitionName} » est encore en cours : clôture-la avant de lancer.`);
  }

  if (type === "DAILY_MATCH") {
    const { startsOn, endsOn, publishFrom } = calendar;
    if (!startsOn || !endsOn) blocking.push("Dates de début et de fin à saisir.");
    else if (endsOn < startsOn) blocking.push("La fin est avant le début.");
    else if (daysBetween(startsOn, endsOn).length > MAX_COMPETITION_DAYS) {
      blocking.push(`${MAX_COMPETITION_DAYS} jours au plus.`);
    }
    if (!publishFrom) blocking.push("Premier jour d'apparition des matchs à saisir.");
    if (payload.picks.length === 0) blocking.push("Aucun match choisi.");
    const offDays = new Set(calendar.offDays);
    const outside = payload.picks.filter((p) => !startsOn || !endsOn || p.day < startsOn || p.day > endsOn || offDays.has(p.day));
    if (outside.length > 0) blocking.push(`Matchs hors dates ou un jour sans match : ${listDays([...new Set(outside.map((p) => p.day))])}.`);
    const started = payload.picks.filter((p) => Date.parse(p.date) <= nowMs);
    if (started.length > 0) blocking.push(`Matchs déjà commencés : ${listDays([...new Set(started.map((p) => p.day))])}.`);
    if (payload.picks.some((p) => usedRefs.has(p.ref))) blocking.push("Un match choisi est déjà utilisé par une compétition.");
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const p of payload.picks) {
      for (const team of [p.home, p.away]) {
        if (seen.has(`${p.day}:${team}`)) twice.add(p.day);
        seen.add(`${p.day}:${team}`);
      }
    }
    if (twice.size > 0) blocking.push(`Une équipe joue deux fois le même soir : ${listDays([...twice])}.`);

    const early = publishFrom ? payload.picks.filter((p) => p.day < publishFrom) : [];
    if (early.length > 0) {
      warnings.push(`Matchs avant le premier jour d'apparition, publiés le jour même : ${listDays([...new Set(early.map((p) => p.day))])}.`);
    }

    const filled = new Set(payload.picks.map((p) => p.day));
    const empty = competitionDays(payload).filter((d) => !offDays.has(d) && !filled.has(d));
    if (empty.length > 0) {
      warnings.push(
        payload.drawMode === "RANDOM"
          ? `Soirs sans match, tirés au sort automatiquement plus tard : ${listDays(empty)}.`
          : `Soirs sans match : ${listDays(empty)}.`,
      );
    }
  }

  if (type === "NBA_CUP") {
    const windows = payload.calendar.roundWindows;
    const rounds = windows ? [windows.CUP_QUARTERS, windows.CUP_SEMIS, windows.CUP_FINAL] : [];
    if (rounds.length !== 3 || rounds.some((days) => days.length === 0)) {
      blocking.push("Jours de chaque tour à saisir (quarts, demies, finale).");
    } else {
      const sorted = rounds.map((days) => [...days].sort());
      if (sorted[1][0] <= sorted[0].at(-1)! || sorted[2][0] <= sorted[1].at(-1)!) {
        blocking.push("Les tours doivent se suivre : quarts, demies, puis finale.");
      }
      if (sorted[0][0] < today && payload.cup.some((tie) => !tie.ref)) blocking.push("Les jours des quarts sont passés.");
    }
    checkTies(payload.cup, 4, blocking);
    if (payload.cup.some((tie) => tie.date && Date.parse(tie.date) <= nowMs)) blocking.push("Un quart a déjà commencé.");
    if (payload.cup.some((tie) => tie.ref && usedRefs.has(tie.ref))) blocking.push("Un quart est déjà utilisé par une compétition.");
    if (payload.cup.some((tie) => !tie.ref)) {
      warnings.push("Quarts sans horaire : la synchro créera les matchs quelques jours avant.");
    }
  }

  if (type === "PLAYOFFS") {
    if (!calendar.startsOn) blocking.push("Date de début à saisir.");
    else if (calendar.startsOn < today) blocking.push("La date de début est passée.");
    checkTies(payload.playoffs, 8, blocking);
  }

  const ranges = draftWeekRanges({ ...payload, calendar });
  const inRange = new Set(ranges.map((r) => r.weekEndDate));
  const complete = payload.weeks.filter((w) => w.name.trim() && w.question.trim() && w.teams.length > 0);
  const ignored = payload.weeks.filter((w) => (w.name || w.question || w.teams.length > 0) && !complete.includes(w));
  // Un nom ou une question saisis seraient perdus au lancement : on bloque. Des
  // équipes seules restent permises, elles servent au choix des matchs.
  const unfinished = ignored.filter((w) => w.name.trim() || w.question.trim());
  if (unfinished.length > 0) {
    const labels = unfinished.map((w) => {
      const lacking = [!w.name.trim() && "nom", !w.question.trim() && "question", w.teams.length === 0 && "équipe"].filter(Boolean);
      return `${weekRangeLabel(w.weekEndDate)} (${lacking.join(", ")})`;
    });
    blocking.push(`Semaines à compléter : ${labels.join(" ; ")}.`);
  }
  if (ignored.length > unfinished.length) {
    warnings.push(
      `${plural(ignored.length - unfinished.length, "semaine sans habillage complet (nom, question, équipe), non créée", "semaines sans habillage complet (nom, question, équipe), non créées")}.`,
    );
  }
  if (type === "DAILY_MATCH" || payload.weeks.length > 0) {
    const themed = new Set(complete.map((w) => w.weekEndDate));
    const bare = ranges.filter((r) => !themed.has(r.weekEndDate));
    if (bare.length > 0) warnings.push(`${plural(bare.length, "semaine")} sans thème.`);
    const partial = ranges.filter((r) => r.incomplete).length;
    if (partial > 0) warnings.push(`${plural(partial, "semaine incomplète", "semaines incomplètes")} en début ou fin.`);
  }
  if (complete.some((w) => !inRange.has(w.weekEndDate))) warnings.push("Des semaines hors des dates ne seront pas créées.");

  const announcements = checkAnnouncements(payload.announcements, today, nowMs);
  blocking.push(...announcements.blocking);
  warnings.push(...announcements.warnings);

  return { blocking, warnings };
}

function checkTies(ties: { a: string | null; b: string | null }[], count: number, blocking: string[]): void {
  const known = ties.filter((t) => t.a && t.b).length;
  if (known < count) blocking.push(`Affiches à compléter : ${known} sur ${count}.`);
  const teams = ties.flatMap((t) => [t.a, t.b]).filter((id): id is string => id !== null);
  if (new Set(teams).size !== teams.length) blocking.push("Une équipe est choisie deux fois.");
}

// -------------------------------------------------- relecture des horaires

/** Compare les matchs choisis au calendrier relu. Un jour non relu (absent de
 *  `fresh`) n'est pas jugé. */
export function scheduleChanges(
  selected: { ref: string; day: string; date: string }[],
  fresh: Record<string, CalendarGame[]>,
): ScheduleChange[] {
  const changes: ScheduleChange[] = [];
  for (const match of selected) {
    const games = fresh[match.day];
    if (!games) continue;
    const game = games.find((g) => g.ref === match.ref);
    if (!game) changes.push({ ref: match.ref, day: match.day, kind: "gone", before: match.date, after: null });
    else if (Date.parse(game.date) !== Date.parse(match.date)) {
      changes.push({ ref: match.ref, day: match.day, kind: "moved", before: match.date, after: game.date });
    }
  }
  return changes;
}

// ------------------------------------------------ chargement du calendrier

export type FetchDay = (day: string) => Promise<{ games: CalendarGame[]; requestsRemaining: number | null }>;

export type LoadedDays = {
  days: Record<string, CalendarGame[]>;
  /** Message d'arrêt (quota ou panne), null si tout a été chargé. */
  stopped: string | null;
};

/** Une requête par jour, dans l'ordre ; arrêt propre sous le seuil de quota. */
export async function loadDays(days: string[], fetchDay: FetchDay, minRemaining: number): Promise<LoadedDays> {
  const loaded: Record<string, CalendarGame[]> = {};
  for (let i = 0; i < days.length; i++) {
    let result: Awaited<ReturnType<FetchDay>>;
    try {
      result = await fetchDay(days[i]);
    } catch {
      return { days: loaded, stopped: "Calendrier NBA injoignable : réessaie plus tard." };
    }
    loaded[days[i]] = result.games;
    if (result.requestsRemaining !== null && result.requestsRemaining < minRemaining && i < days.length - 1) {
      return {
        days: loaded,
        stopped: `Chargement arrêté : le calendrier NBA est limité à 100 lectures par jour, il en reste ${result.requestsRemaining}, gardées pour les scores. Les jours chargés sont enregistrés, reprends demain matin.`,
      };
    }
  }
  return { days: loaded, stopped: null };
}

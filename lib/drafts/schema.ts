import { z } from "zod";
import { announcementsSchema } from "@/lib/announcements/content";

// Contenu d'un brouillon de compétition (`competition_drafts.payload`), validé
// côté serveur à chaque enregistrement. La base revalide tout au lancement
// (fonction launch_competition).

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const teamId = z.string().uuid();
const ref = z.string().regex(/^\d{1,18}$/);
const isoDate = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "date invalide");

export const DRAW_MODES = ["MANUAL", "TEAMS", "RANDOM"] as const;
export type DrawMode = (typeof DRAW_MODES)[number];

export const THEME_KEYS = ["default", "christmas", "nba_cup", "playoffs"] as const;

export const gameSchema = z.object({ ref, date: isoDate, home: teamId, away: teamId });
/** Un match du calendrier NBA, avec nos identifiants d'équipes. */
export type CalendarGame = z.infer<typeof gameSchema>;

const identitySchema = z.object({
  tagline: z.string().max(140).nullable(),
  themeKey: z.enum(THEME_KEYS),
  weeklyRanking: z.boolean(),
  personalBets: z.boolean(),
  // Défauts : un brouillon enregistré avant ces réglages garde son identité.
  nightJournal: z.boolean().default(false),
  nightJournalAutoPublish: z.boolean().default(false),
});

const calendarSchema = z.object({
  startsOn: day.nullable(),
  endsOn: day.nullable(),
  offDays: z.array(day).max(366),
  publishFrom: day.nullable(),
  publishWindowDays: z.number().int().min(1).max(366),
  roundWindows: z
    .object({
      CUP_QUARTERS: z.array(day).max(7),
      CUP_SEMIS: z.array(day).max(7),
      CUP_FINAL: z.array(day).max(7),
    })
    .optional(),
});

export const pickSchema = gameSchema.extend({ day, manual: z.boolean() });
export type Pick = z.infer<typeof pickSchema>;

const cupTieSchema = z.object({
  a: teamId.nullable(),
  b: teamId.nullable(),
  ref: ref.nullable(),
  date: isoDate.nullable(),
});
export type CupTie = z.infer<typeof cupTieSchema>;

const playoffTieSchema = z.object({ a: teamId.nullable(), b: teamId.nullable() });
export type PlayoffTie = z.infer<typeof playoffTieSchema>;

export const weekSchema = z.object({
  weekEndDate: day,
  name: z.string().max(40),
  question: z.string().max(90),
  teams: z.array(z.string().regex(/^[A-Z]{3}$/)).max(3),
  publish: z.boolean(),
  drawMode: z.enum(DRAW_MODES).nullable(),
});
export type DraftWeek = z.infer<typeof weekSchema>;

/** Ce que les écrans peuvent enregistrer (le calendrier chargé et le contrôle
 *  des horaires sont écrits par le serveur seul). */
export const editableSchema = z.object({
  identity: identitySchema,
  calendar: calendarSchema,
  drawMode: z.enum(DRAW_MODES),
  onePerNight: z.boolean(),
  fillEmptyNights: z.boolean(),
  picks: z.array(pickSchema).max(2000),
  /** Matchs retirés à la main : le choix automatique ne les reprend pas. */
  excluded: z.array(ref).max(2000),
  cup: z.array(cupTieSchema).length(4),
  playoffs: z.array(playoffTieSchema).length(8),
  weeks: z.array(weekSchema).max(60),
  /** null tant que l'étape Annonces n'a pas été ouverte. */
  announcements: announcementsSchema.nullable(),
});
export type DraftEditable = z.infer<typeof editableSchema>;

export type ScheduleChange = {
  ref: string;
  day: string;
  kind: "moved" | "gone";
  before: string;
  after: string | null;
};

export type ScheduleCheck = {
  at: string;
  changes: ScheduleChange[];
  /** Jours dont les horaires n'ont pas pu être relus. */
  unverified: string[];
  error: string | null;
};

export type DraftPayload = DraftEditable & {
  calendarDays: Record<string, CalendarGame[]>;
  check: ScheduleCheck | null;
  /** Calculé au lancement, lu par launch_competition. */
  closedDays?: string[];
};

export function emptyPayload(today: string): DraftPayload {
  return {
    identity: {
      tagline: null,
      themeKey: "default",
      weeklyRanking: false,
      personalBets: true,
      nightJournal: false,
      nightJournalAutoPublish: false,
    },
    calendar: {
      startsOn: null,
      endsOn: null,
      offDays: [],
      publishFrom: today,
      publishWindowDays: 7,
      roundWindows: { CUP_QUARTERS: [], CUP_SEMIS: [], CUP_FINAL: [] },
    },
    drawMode: "MANUAL",
    onePerNight: true,
    fillEmptyNights: false,
    picks: [],
    excluded: [],
    cup: Array.from({ length: 4 }, () => ({ a: null, b: null, ref: null, date: null })),
    playoffs: Array.from({ length: 8 }, () => ({ a: null, b: null })),
    weeks: [],
    announcements: null,
    calendarDays: {},
    check: null,
  };
}

/** Lecture tolérante d'une ligne de la base : toute partie absente ou abîmée
 *  repart de sa valeur vide. */
export function readPayload(raw: unknown, today: string): DraftPayload {
  const base = emptyPayload(today);
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...base } as Record<string, unknown>;
  for (const [key, schema] of Object.entries(editableSchema.shape)) {
    const parsed = (schema as z.ZodType).safeParse(source[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  if (source.calendarDays && typeof source.calendarDays === "object") out.calendarDays = source.calendarDays;
  if (source.check && typeof source.check === "object") out.check = source.check;
  return out as DraftPayload;
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logAdminAction } from "@/lib/actions/audit";
import { toClientError } from "@/lib/actions/errors";
import { announcementsSchema, checkAnnouncements, readAnnouncements } from "@/lib/announcements/content";
import { isFailure, requireAdmin, type AdminSession } from "@/lib/admin/requireAdmin";
import { invalidateAllCommonData } from "@/lib/cache/commonData";
import { isCompetitionType } from "@/lib/competitions/types";
import { CRON_MIN_REMAINING } from "@/lib/dailyMatch/draw";
import { parisDateKey } from "@/lib/dates/paris";
import { plural } from "@/lib/labels/plural";
import { calendarFetcher } from "@/lib/drafts/calendar";
import { attachCupGames } from "@/lib/drafts/cup";
import { copyName, duplicateCompetitionPayload, duplicateDraftPayload, type DuplicableCompetition } from "@/lib/drafts/duplicate";
import { competitionDays, DAYS_PER_LOAD, deriveCalendar, loadDays, manualEmptyNights, missingItems, scheduleChanges } from "@/lib/drafts/rules";
import {
  editableSchema,
  emptyPayload,
  gameSchema,
  readPayload,
  type CalendarGame,
  type DraftPayload,
} from "@/lib/drafts/schema";
import { getUsedMatchRefs } from "@/lib/queries/admin-drafts";

// Brouillons de compétition : création, enregistrement, calendrier NBA,
// lancement, puis retouches du Match du jour en cours. La RLS et les fonctions
// SQL revérifient toutes le rôle admin.

export type DraftResult =
  | { success: true; updatedAt: string; payload: DraftPayload; message?: string }
  | { success: false; error: string; updatedAt?: string };

export type SimpleResult =
  | { success: true; message: string }
  | { success: false; error: string; updatedAt?: string };

/** Requêtes gardées pour les synchros de la journée (une vingtaine par jour). */
const LOAD_MIN_REMAINING = 25;
/** Jours relus au plus avant un lancement. */
const DAYS_PER_CHECK = 14;
/** Âge maximal de la relecture des horaires au moment du lancement. */
const CHECK_MAX_AGE_MS = 30 * 60 * 1000;

const LIST_PATH = "/admin/competitions";
const STALE = "Ce brouillon a changé ailleurs : recharge la page.";

type Row = { id: string; type: string; name: string; payload: unknown; updated_at: string; launched_at: string | null };

async function readDraft(session: AdminSession, id: string): Promise<Row | null> {
  if (!z.string().uuid().safeParse(id).success) return null;
  const { data } = await session.supabase
    .from("competition_drafts")
    .select("id, type, name, payload, updated_at, launched_at")
    .eq("id", id)
    .maybeSingle<Row>();
  return data && !data.launched_at ? data : null;
}

/** Écrit seulement si personne n'a écrit entre-temps. */
async function writeDraft(
  session: AdminSession,
  row: Row,
  payload: DraftPayload,
  name: string = row.name,
): Promise<DraftResult> {
  const { data, error } = await session.supabase
    .from("competition_drafts")
    .update({ name, payload, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("updated_at", row.updated_at)
    .is("launched_at", null)
    .select("updated_at")
    .maybeSingle<{ updated_at: string }>();
  if (error) return { success: false, error: toClientError("writeDraft", error) };
  if (!data) return { success: false, error: STALE };
  return { success: true, updatedAt: data.updated_at, payload };
}

export async function createDraft(formData: FormData): Promise<void> {
  const type = String(formData.get("type") ?? "");
  const session = await requireAdmin();
  if (isFailure(session) || !isCompetitionType(type)) redirect(LIST_PATH);
  const payload = emptyPayload(parisDateKey(Date.now()));
  if (type === "NBA_CUP") payload.identity.themeKey = "nba_cup";
  if (type === "PLAYOFFS") payload.identity.themeKey = "playoffs";
  const { data, error } = await session.supabase
    .from("competition_drafts")
    .insert({ type, payload, created_by: session.userId })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) redirect(LIST_PATH);
  redirect(`${LIST_PATH}/brouillons/${data.id}`);
}

async function insertCopy(session: AdminSession, type: string, name: string, payload: DraftPayload): Promise<never> {
  const { data, error } = await session.supabase
    .from("competition_drafts")
    .insert({ type, name, payload, created_by: session.userId })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) redirect(LIST_PATH);
  redirect(`${LIST_PATH}/brouillons/${data.id}`);
}

/** Nouveau brouillon à partir d'un brouillon : réglages et textes seulement. */
export async function duplicateDraft(formData: FormData): Promise<void> {
  const session = await requireAdmin();
  if (isFailure(session)) redirect(LIST_PATH);
  const row = await readDraft(session, String(formData.get("id") ?? ""));
  if (!row) redirect(LIST_PATH);
  const today = parisDateKey(Date.now());
  await insertCopy(session, row.type, copyName(row.name), duplicateDraftPayload(readPayload(row.payload, today), today));
}

/** Idem à partir d'une compétition terminée. */
export async function duplicateCompetition(formData: FormData): Promise<void> {
  const session = await requireAdmin();
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (isFailure(session) || !id.success) redirect(LIST_PATH);
  const [{ data: competition }, { data: announcements }] = await Promise.all([
    session.supabase
      .from("competitions")
      .select("name, type, tagline, theme_key, weekly_ranking, personal_bets, night_journal, night_journal_settings, publish_window_days, draw_mode")
      .eq("id", id.data)
      .neq("status", "ACTIVE")
      .maybeSingle<DuplicableCompetition & { name: string; type: string }>(),
    session.supabase.from("competition_announcements").select("content").eq("competition_id", id.data).maybeSingle<{ content: unknown }>(),
  ]);
  if (!competition) redirect(LIST_PATH);
  const payload = duplicateCompetitionPayload(competition, announcements?.content, parisDateKey(Date.now()));
  await insertCopy(session, competition.type, copyName(competition.name), payload);
}

export async function deleteDraft(id: string): Promise<SimpleResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  if (!z.string().uuid().safeParse(id).success) return { success: false, error: "Brouillon introuvable." };
  const { error } = await session.supabase.from("competition_drafts").delete().eq("id", id).is("launched_at", null);
  if (error) return { success: false, error: toClientError("deleteDraft", error) };
  revalidatePath(LIST_PATH);
  return { success: true, message: "Brouillon supprimé." };
}

export async function saveDraft(input: {
  id: string;
  updatedAt: string;
  name: string;
  draft: unknown;
}): Promise<DraftResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const parsed = editableSchema.safeParse(input.draft);
  const name = z.string().max(80).safeParse(input.name);
  if (!parsed.success || !name.success) return { success: false, error: "Saisie refusée : vérifie les champs." };
  const row = await readDraft(session, input.id);
  if (!row) return { success: false, error: "Brouillon introuvable." };
  if (row.updated_at !== input.updatedAt) return { success: false, error: STALE };
  const stored = readPayload(row.payload, parisDateKey(Date.now()));
  const next = { ...stored, ...parsed.data };
  // Matchs ou dates modifiés : la relecture des horaires ne vaut plus.
  const checked = (d: DraftPayload) => JSON.stringify([d.picks, d.cup, d.calendar]);
  if (checked(next) !== checked(stored)) next.check = null;
  return writeDraft(session, row, next, name.data);
}

/** Charge les prochains jours demandés qui ne sont pas encore dans le
 *  brouillon (ou les relit avec `refresh`). */
export async function loadCalendar(input: {
  id: string;
  days: string[];
  refresh?: boolean;
}): Promise<DraftResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const row = await readDraft(session, input.id);
  if (!row) return { success: false, error: "Brouillon introuvable." };
  const today = parisDateKey(Date.now());
  const payload = readPayload(row.payload, today);
  const windows = payload.calendar.roundWindows;
  const allowed = new Set([...competitionDays(payload), ...(windows?.CUP_QUARTERS ?? [])]);
  const days = input.days
    .filter((day) => allowed.has(day) && (input.refresh || !payload.calendarDays[day]))
    .slice(0, DAYS_PER_LOAD);
  if (days.length === 0) return { success: true, updatedAt: row.updated_at, payload, message: "Déjà chargé." };

  let loaded;
  try {
    loaded = await loadDays(days, await calendarFetcher({ reuse: !input.refresh }), LOAD_MIN_REMAINING);
  } catch (error) {
    return { success: false, error: toClientError("loadCalendar", { message: String(error) }) };
  }
  const count = Object.keys(loaded.days).length;
  if (count === 0) return { success: false, error: loaded.stopped ?? "Rien à charger." };
  const written = await writeDraft(session, row, { ...payload, calendarDays: { ...payload.calendarDays, ...loaded.days } });
  return written.success ? { ...written, message: loaded.stopped ?? `${plural(count, "jour chargé", "jours chargés")}.` } : written;
}

/** Matchs choisis à relire avant le lancement. */
function selectedMatches(type: string, payload: DraftPayload): { ref: string; day: string; date: string }[] {
  if (type === "DAILY_MATCH") return payload.picks;
  if (type !== "NBA_CUP") return [];
  const quarterDays = payload.calendar.roundWindows?.CUP_QUARTERS ?? [];
  return payload.cup.flatMap((tie) => {
    if (!tie.ref || !tie.date) return [];
    const day = quarterDays.find((d) => payload.calendarDays[d]?.some((g) => g.ref === tie.ref));
    return day ? [{ ref: tie.ref, day, date: tie.date }] : [];
  });
}

export async function checkSchedule(id: string): Promise<DraftResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const row = await readDraft(session, id);
  if (!row) return { success: false, error: "Brouillon introuvable." };
  const payload = readPayload(row.payload, parisDateKey(Date.now()));
  if (row.type === "NBA_CUP") {
    payload.cup = attachCupGames(payload.cup, payload.calendar.roundWindows?.CUP_QUARTERS ?? [], payload.calendarDays);
  }
  const selected = selectedMatches(row.type, payload);
  const days = [...new Set(selected.map((m) => m.day))].sort();

  let fresh: Record<string, CalendarGame[]> = {};
  let error: string | null = null;
  if (days.length > 0) {
    try {
      const loaded = await loadDays(days.slice(0, DAYS_PER_CHECK), await calendarFetcher(), CRON_MIN_REMAINING);
      fresh = loaded.days;
      error = loaded.stopped;
    } catch {
      error = "Calendrier NBA injoignable.";
    }
  }
  const check = {
    at: new Date().toISOString(),
    changes: scheduleChanges(selected, fresh),
    unverified: days.filter((day) => !fresh[day]),
    error,
  };
  return writeDraft(session, row, { ...payload, calendarDays: { ...payload.calendarDays, ...fresh }, check });
}

export async function launchDraft(input: {
  id: string;
  acceptUnverified: boolean;
}): Promise<SimpleResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const row = await readDraft(session, input.id);
  if (!row || !isCompetitionType(row.type)) return { success: false, error: "Brouillon introuvable ou déjà lancé." };
  const today = parisDateKey(Date.now());
  const payload = readPayload(row.payload, today);
  payload.calendar = deriveCalendar(row.type, payload, today);
  if (row.type === "NBA_CUP") {
    payload.cup = attachCupGames(payload.cup, payload.calendar.roundWindows?.CUP_QUARTERS ?? [], payload.calendarDays);
  }

  const { data: active } = await session.supabase
    .from("competitions")
    .select("name")
    .eq("status", "ACTIVE")
    .maybeSingle<{ name: string }>();
  const { blocking } = missingItems({
    type: row.type,
    name: row.name,
    payload,
    today,
    nowMs: Date.now(),
    usedRefs: new Set(await getUsedMatchRefs()),
    activeCompetitionName: active?.name ?? null,
  });
  if (blocking.length > 0) return { success: false, error: blocking.join(" ") };

  if (selectedMatches(row.type, payload).length > 0) {
    const check = payload.check;
    if (!check || Date.now() - Date.parse(check.at) > CHECK_MAX_AGE_MS) {
      return { success: false, error: "Vérifie d'abord les horaires." };
    }
    if (check.changes.length > 0) return { success: false, error: "Des horaires ont changé : applique-les puis revérifie." };
    if ((check.unverified.length > 0 || check.error) && !input.acceptUnverified) {
      return { success: false, error: "Des horaires n'ont pas pu être relus : confirme pour lancer quand même." };
    }
  }

  const written = await writeDraft(session, row, { ...payload, closedDays: manualEmptyNights(payload) });
  if (!written.success) return written;
  const { error } = await session.supabase.rpc("launch_competition", { p_draft_id: row.id });
  // Le brouillon vient d'être réécrit : l'écran doit suivre, sinon « a changé ailleurs ».
  if (error) return { success: false, error: error.message, updatedAt: written.updatedAt };
  invalidateAllCommonData();
  revalidatePath("/", "layout");
  return { success: true, message: "Compétition lancée." };
}

// ------------------------------------------- retouches après le lancement

export async function updateCompetitionText(input: {
  id: string;
  name: string;
  tagline: string;
}): Promise<SimpleResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const parsed = z
    .object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80), tagline: z.string().trim().max(140) })
    .safeParse(input);
  if (!parsed.success) return { success: false, error: "Nom obligatoire (80 caractères), phrase de 140 caractères au plus." };
  const { id, name, tagline } = parsed.data;
  const { data, error } = await session.supabase
    .from("competitions")
    .update({ name, tagline: tagline || null })
    .eq("id", id)
    .eq("status", "ACTIVE")
    .select("id")
    .maybeSingle();
  if (error || !data) return { success: false, error: error ? toClientError("updateCompetitionText", error) : "Compétition introuvable." };
  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "UPDATE_COMPETITION",
    targetType: "competition",
    targetId: id,
    after: { name, tagline },
  });
  revalidatePath("/", "layout");
  return { success: true, message: "Enregistré." };
}

/** Matchs NBA d'un soir non encore utilisés (une requête Highlightly). */
export async function loadNight(day: string): Promise<{ success: true; games: CalendarGame[] } | { success: false; error: string }> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { success: false, error: "Date invalide." };
  try {
    const { games } = await (await calendarFetcher())(day);
    const used = new Set(await getUsedMatchRefs());
    return { success: true, games: games.filter((g) => !used.has(g.ref) && Date.parse(g.date) > Date.now()) };
  } catch {
    return { success: false, error: "Calendrier NBA injoignable : réessaie plus tard." };
  }
}

export async function addMatches(day: string, games: CalendarGame[]): Promise<SimpleResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const parsed = z.array(gameSchema).min(1).max(20).safeParse(games);
  if (!parsed.success || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { success: false, error: "Choix invalide." };
  const { error } = await session.supabase.rpc("add_daily_matches", { p_day: day, p_matches: parsed.data });
  if (error) return { success: false, error: error.message };
  invalidateAllCommonData();
  revalidatePath("/", "layout");
  return { success: true, message: parsed.data.length > 1 ? "Matchs ajoutés." : "Match ajouté." };
}

export async function removeMatch(matchId: string): Promise<SimpleResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  if (!z.string().uuid().safeParse(matchId).success) return { success: false, error: "Match introuvable." };
  const { error } = await session.supabase.rpc("remove_daily_match", { p_match: matchId });
  if (error) return { success: false, error: error.message };
  invalidateAllCommonData();
  revalidatePath("/", "layout");
  return { success: true, message: "Match retiré." };
}

/** Annonces d'une compétition lancée avec le parcours (la base refuse de toucher
 *  un message déjà envoyé). */
export async function updateAnnouncements(competitionId: string, value: unknown): Promise<SimpleResult> {
  const session = await requireAdmin();
  if (isFailure(session)) return { success: false, error: session.error };
  const id = z.string().uuid().safeParse(competitionId);
  const parsed = announcementsSchema.safeParse(value);
  if (!id.success || !parsed.success) return { success: false, error: "Saisie refusée : vérifie les champs." };
  const { data: current } = await session.supabase
    .from("competition_announcements")
    .select("content")
    .eq("competition_id", id.data)
    .maybeSingle<{ content: unknown }>();
  if (!current) return { success: false, error: "Annonces introuvables." };
  // Un message inchangé n'est pas revérifié : sa date peut être passée.
  const stored = readAnnouncements(current.content)?.launch;
  const unchanged = JSON.stringify(stored) === JSON.stringify(parsed.data.launch);
  const { blocking } = checkAnnouncements(
    { ...parsed.data, launch: unchanged ? { ...parsed.data.launch, enabled: false } : parsed.data.launch },
    parisDateKey(Date.now()),
    Date.now(),
  );
  if (blocking.length > 0) return { success: false, error: blocking.join(" ") };
  const { error } = await session.supabase
    .from("competition_announcements")
    .update({ content: parsed.data, updated_at: new Date().toISOString() })
    .eq("competition_id", id.data);
  if (error) return { success: false, error: toClientError("updateAnnouncements", error) };
  await logAdminAction(session.supabase, {
    actorUserId: session.userId,
    action: "UPDATE_COMPETITION",
    targetType: "competition",
    targetId: id.data,
    after: { announcements: parsed.data },
  });
  revalidatePath("/", "layout");
  return { success: true, message: "Annonces enregistrées." };
}

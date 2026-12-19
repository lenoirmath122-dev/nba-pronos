import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/admin/fetchAll";
import { getServiceClient } from "@/lib/supabase/service";
import { extractTokenUserIds, type TokenUserInfo } from "@/lib/weeklyPopup/tokens";
import type { EditionStatus, JournalEditionContent, PersonalEdition, ThemeKey } from "../content";
import { isThemeKey } from "../content";
import { parseNightJournalSettings, type NightJournalSettings } from "../generate";
import type { NightWarning } from "../types";
import { buildResendPrefill, canResendNotification, type ResendPrefill } from "./resend";
import { attemptsTotals, splitWarnings, viewStats, type ViewStats } from "./present";

// Journal de la nuit, Lot 3 : lectures de l'admin (service_role : les tables
// n'ont aucune policy joueur ; la page est derrière le garde du layout admin).

type Client = SupabaseClient;
const HINT = "migration 20261223100000 poussée ?";

export type AdminCompetition = { id: string; name: string; enabled: boolean; themeKey: ThemeKey; settings: NightJournalSettings; rawSettings: unknown };

export async function readActiveCompetition(client: Client): Promise<AdminCompetition | null> {
  const { data, error } = await client
    .from("competitions")
    .select("id, name, theme_key, night_journal, night_journal_settings")
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new Error(`Lecture de la compétition (${HINT}) : ${error.message}`);
  if (!data) return null;
  return {
    id: String(data.id),
    name: String(data.name),
    enabled: data.night_journal === true,
    themeKey: isThemeKey(String(data.theme_key)) ? (data.theme_key as ThemeKey) : "default",
    settings: parseNightJournalSettings(data.night_journal_settings),
    rawSettings: data.night_journal_settings,
  };
}

export type EditionListItem = {
  id: string;
  recapDate: string;
  version: number;
  status: EditionStatus;
  blocking: number;
  warnings: number;
  model: string | null;
  fallbacks: number;
  costUsd: number;
  views: number;
  publishedAt: string | null;
  publishAt: string | null;
};

export async function listEditions(client: Client, competitionId: string, opts: { includeReplaced: boolean }): Promise<EditionListItem[]> {
  let q = client
    .from("night_journal_editions")
    .select("id, recap_date, version, status, warnings, model, attempts, published_at, publish_at")
    .eq("competition_id", competitionId)
    .order("recap_date", { ascending: false })
    .order("version", { ascending: false })
    .limit(90);
  if (!opts.includeReplaced) q = q.neq("status", "SUPERSEDED");
  const { data, error } = await q;
  if (error) throw new Error(`Lecture des éditions (${HINT}) : ${error.message}`);
  const rows = (data ?? []) as Record<string, unknown>[];
  const ids = rows.map((r) => String(r.id));
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const views = await fetchAll<{ edition_id: string }>((from, to) =>
      client.from("night_journal_views").select("edition_id").in("edition_id", ids).order("edition_id").range(from, to),
    );
    for (const v of views) counts.set(v.edition_id, (counts.get(v.edition_id) ?? 0) + 1);
  }
  return rows.map((r) => {
    const w = splitWarnings(r.warnings);
    const t = attemptsTotals(r.attempts);
    return {
      id: String(r.id),
      recapDate: String(r.recap_date),
      version: Number(r.version),
      status: r.status as EditionStatus,
      blocking: w.blocking.length,
      warnings: w.blocking.length + w.others.length,
      model: (r.model as string | null) ?? null,
      fallbacks: t.fallbacks,
      costUsd: t.costUsd,
      views: counts.get(String(r.id)) ?? 0,
      publishedAt: (r.published_at as string | null) ?? null,
      publishAt: (r.publish_at as string | null) ?? null,
    };
  });
}

export type UserRow = { id: string; pseudo: string; status: string; optOut: boolean };

/** Joueurs d'aujourd'hui, par lots (pseudo réel : l'admin le voit toujours). */
export async function readUsers(client: Client, ids: string[]): Promise<Map<string, UserRow>> {
  const out = new Map<string, UserRow>();
  const unique = [...new Set(ids.map((i) => i.toLowerCase()))];
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await client.from("users").select("id, pseudo, status, popup_mentions_opt_out").in("id", unique.slice(i, i + 100));
    if (error) throw new Error(`Lecture des joueurs : ${error.message}`);
    for (const u of data ?? []) {
      out.set(String(u.id).toLowerCase(), { id: String(u.id), pseudo: String(u.pseudo ?? ""), status: String(u.status ?? ""), optOut: u.popup_mentions_opt_out === true });
    }
  }
  return out;
}

/** Table de résolution pour l'admin : pseudo réel, jamais « discret ». */
export const adminUsers = (users: Map<string, UserRow>): Map<string, TokenUserInfo> =>
  new Map([...users].map(([id, u]) => [id, { pseudo: u.pseudo, popupMentionsOptOut: false }]));

/** Joueurs citables dans une retouche : ceux de l'édition (jetons, éditions perso) et leurs pseudos réels. */
export const closedSetOf = (users: Map<string, UserRow>) => [...users.values()].filter((u) => u.status === "ACTIVE" || u.status === "").map((u) => ({ userId: u.id, pseudo: u.pseudo }));

export type EditionRow = {
  id: string;
  competition_id: string;
  recap_date: string;
  version: number;
  status: EditionStatus;
  theme_key: string;
  publish_at: string | null;
  expires_at: string | null;
  published_at: string | null;
  published_by: string | null;
  content: JournalEditionContent | null;
  warnings: NightWarning[];
  attempts: unknown;
  model: string | null;
  prompt_version: string | null;
  generation_started_at: string | null;
  updated_at: string;
};

const EDITION_COLUMNS =
  "id, competition_id, recap_date, version, status, theme_key, publish_at, expires_at, published_at, published_by, content, warnings, attempts, model, prompt_version, generation_started_at, updated_at";

export async function readEdition(client: Client, id: string): Promise<EditionRow | null> {
  const { data, error } = await client.from("night_journal_editions").select(EDITION_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Lecture de l'édition (${HINT}) : ${error.message}`);
  return (data as EditionRow | null) ?? null;
}

export type EditionDetail = {
  edition: EditionRow;
  competitionName: string;
  users: Map<string, UserRow>;
  personals: { userId: string; scenario: string; edition: PersonalEdition }[];
  stats: ViewStats & { concerned: number; viewers: number };
  /** Édition publiée et non expirée : la notification peut être renvoyée. */
  canResend: boolean;
  costUsd: number;
  fallbacks: number;
};

export async function readEditionDetail(client: Client, id: string): Promise<EditionDetail | null> {
  const edition = await readEdition(client, id);
  if (!edition) return null;
  const [{ data: comp }, { data: perso, error: persoError }, views] = await Promise.all([
    client.from("competitions").select("name").eq("id", edition.competition_id).maybeSingle(),
    client.from("night_journal_user_editions").select("user_id, scenario_key, content").eq("edition_id", id),
    fetchAll<{ user_id: string; source: string }>((from, to) =>
      client.from("night_journal_views").select("user_id, source").eq("edition_id", id).order("user_id").range(from, to),
    ),
  ]);
  if (persoError) throw new Error(`Lecture de « Ma nuit » : ${persoError.message}`);
  const personals = ((perso ?? []) as { user_id: string; scenario_key: string; content: PersonalEdition }[]).map((p) => ({
    userId: p.user_id,
    scenario: p.scenario_key,
    edition: p.content,
  }));
  const ids = new Set<string>(personals.map((p) => p.userId.toLowerCase()));
  const scan = JSON.stringify([edition.content, edition.warnings, personals.map((p) => p.edition.editorial)]);
  for (const t of extractTokenUserIds(scan.replace(/\\"/g, '"'))) ids.add(t);
  for (const m of scan.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)) ids.add(m[0].toLowerCase());
  const users = await readUsers(client, [...ids]);
  const stats = viewStats(views);
  const totals = attemptsTotals(edition.attempts);
  return {
    edition,
    competitionName: String(comp?.name ?? ""),
    users,
    personals,
    stats: { ...stats, concerned: personals.length, viewers: new Set(views.map((v) => v.user_id)).size },
    canResend: edition.content !== null && canResendNotification(edition.status, edition.expires_at, Date.now()),
    costUsd: totals.costUsd,
    fallbacks: totals.fallbacks,
  };
}

export const adminClient = (): Client => getServiceClient();

/** Pré-remplissage de l'envoi admin pour une édition publiée (null si introuvable, non publiée ou expirée). */
export async function readResendPrefill(client: Client, editionId: string): Promise<ResendPrefill | null> {
  if (!/^[0-9a-f-]{36}$/i.test(editionId)) return null;
  const edition = await readEdition(client, editionId);
  if (!edition?.content || !canResendNotification(edition.status, edition.expires_at, Date.now())) return null;
  const raw = edition.content.league.titre;
  const ids = [...raw.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)].map((m) => m[0]);
  const users = await readUsers(client, ids);
  // Notification joueur : la discrétion est respectée (contrairement à `adminUsers`).
  const info = new Map<string, TokenUserInfo>(
    [...users].filter(([, u]) => u.status === "ACTIVE").map(([id, u]) => [id, { pseudo: u.pseudo, popupMentionsOptOut: u.optOut }]),
  );
  return buildResendPrefill(raw, info);
}

import "server-only";

import { readAnnouncements, type Announcements } from "@/lib/announcements/content";
import { requireAdmin } from "@/lib/admin/requireAdmin";
import { readPayload, type DraftPayload } from "@/lib/drafts/schema";
import { parisDateKey } from "@/lib/dates/paris";
import type { CompetitionType } from "@/lib/competitions/types";
import { getServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

// Brouillons de compétition (lecture par la session admin : la RLS refuse tout
// autre compte).

export type DraftSummary = { id: string; type: CompetitionType; name: string; updatedAt: string };

export type DraftTeam = { id: string; abbreviation: string; name: string; conference: "EAST" | "WEST" | null };

export type Draft = {
  id: string;
  type: CompetitionType;
  name: string;
  payload: DraftPayload;
  updatedAt: string;
};

export type DraftContext = {
  teams: DraftTeam[];
  /** Matchs déjà rattachés à une compétition. */
  usedRefs: string[];
  activeCompetitionName: string | null;
  today: string;
};

type Row = {
  id: string;
  type: CompetitionType;
  name: string;
  payload: unknown;
  updated_at: string;
  launched_at: string | null;
};

/** `null` : table absente (migration pas encore poussée). */
export async function listDrafts(): Promise<DraftSummary[] | null> {
  const supabase = await getServerClient();
  const { data, error } = await supabase
    .from("competition_drafts")
    .select("id, type, name, updated_at")
    .is("launched_at", null)
    .order("updated_at", { ascending: false });
  if (error) return null;
  return (data as Omit<Row, "payload" | "launched_at">[]).map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name,
    updatedAt: r.updated_at,
  }));
}

export async function getDraft(id: string): Promise<Draft | null> {
  const supabase = await getServerClient();
  const { data } = await supabase
    .from("competition_drafts")
    .select("id, type, name, payload, updated_at, launched_at")
    .eq("id", id)
    .maybeSingle<Row>();
  if (!data || data.launched_at) return null;
  return {
    id: data.id,
    type: data.type,
    name: data.name,
    payload: readPayload(data.payload, parisDateKey(Date.now())),
    updatedAt: data.updated_at,
  };
}

/** Réservé aux pages admin (le panneau vérifie le rôle). */
export async function getUsedMatchRefs(): Promise<string[]> {
  const service = getServiceClient();
  const refs: string[] = [];
  // Par pages de 1 000 (limite de l'API) : une saison dépasse ce nombre.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await service
      .from("entity_mappings")
      .select("source_ref")
      .eq("entity_type", "MATCH")
      .eq("source_type", "HIGHLIGHTLY")
      .order("source_ref")
      .range(from, from + 999);
    if (error) throw new Error(`Correspondances de matchs illisibles : ${error.message}`);
    refs.push(...(data ?? []).map((r) => r.source_ref as string));
    if ((data ?? []).length < 1000) return refs;
  }
}

export async function getDraftTeams(): Promise<DraftTeam[]> {
  const supabase = await getServerClient();
  const { data } = await supabase.from("teams").select("id, abbreviation, name, conference").order("name");
  return (data ?? []) as DraftTeam[];
}

/** La garde du layout ne suffit pas : ces lectures passent par service_role. */
async function assertAdmin() {
  const session = await requireAdmin();
  if ("error" in session) throw new Error(session.error);
}

export async function getDraftContext(): Promise<DraftContext> {
  await assertAdmin();
  const supabase = await getServerClient();
  const [teams, usedRefs, active] = await Promise.all([
    getDraftTeams(),
    getUsedMatchRefs(),
    supabase.from("competitions").select("name").eq("status", "ACTIVE").maybeSingle<{ name: string }>(),
  ]);
  return {
    teams,
    usedRefs,
    activeCompetitionName: active.data?.name ?? null,
    today: parisDateKey(Date.now()),
  };
}

// ------------------------------------------- retouches après le lancement

export type ProgramMatch = {
  id: string;
  /** Jour NY « YYYY-MM-DD ». */
  day: string;
  date: string;
  home: string;
  away: string;
  /** Commencé ou déjà pronostiqué : ne change plus. */
  locked: "started" | "predicted" | null;
};

export type ActiveProgram = {
  id: string;
  name: string;
  tagline: string;
  type: CompetitionType;
  /** Match du jour seulement : les matchs à venir (et ceux de ce soir). */
  matches: ProgramMatch[];
};

export async function getActiveProgram(nowMs: number = Date.now()): Promise<ActiveProgram | null> {
  await assertAdmin();
  const supabase = await getServerClient();
  const { data: competition } = await supabase
    .from("competitions")
    .select("id, name, tagline, type")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string; name: string; tagline: string | null; type: CompetitionType }>();
  if (!competition) return null;
  const base = { ...competition, tagline: competition.tagline ?? "" };
  if (competition.type !== "DAILY_MATCH") return { ...base, matches: [] };

  const service = getServiceClient();
  const since = new Date(nowMs - 12 * 3600 * 1000).toISOString();
  const { data: rows, error } = await service
    .from("matches")
    .select("id, series_id, scheduled_at, status, home_team_id, away_team_id")
    .eq("competition_id", competition.id)
    .gte("scheduled_at", since)
    .order("scheduled_at")
    .limit(300);
  if (error) throw new Error(`Matchs illisibles : ${error.message}`);
  type MatchRow = {
    id: string;
    series_id: string;
    scheduled_at: string;
    status: string;
    home_team_id: string;
    away_team_id: string;
  };
  const matches = (rows ?? []) as MatchRow[];
  if (matches.length === 0) return { ...base, matches: [] };

  const [{ data: series }, teams] = await Promise.all([
    service.from("series").select("id, slot_index").in("id", [...new Set(matches.map((m) => m.series_id))]),
    getDraftTeams(),
  ]);
  const slotBySeries = new Map((series ?? []).map((s) => [s.id as string, String(s.slot_index)]));

  const predicted = new Set<string>();
  const ids = matches.map((m) => m.id);
  for (const table of ["match_predictions", "bets"]) {
    for (let from = 0; ; from += 1000) {
      const { data, error: readError } = await service
        .from(table)
        .select("match_id")
        .in("match_id", ids)
        .order("match_id")
        .range(from, from + 999);
      if (readError) throw new Error(`Pronos illisibles : ${readError.message}`);
      for (const row of data ?? []) predicted.add(row.match_id as string);
      if ((data ?? []).length < 1000) break;
    }
  }

  const abbr = new Map(teams.map((t) => [t.id, t.abbreviation]));
  return {
    ...base,
    matches: matches.map((m) => {
      const slot = slotBySeries.get(m.series_id) ?? "";
      return {
        id: m.id,
        day: `${slot.slice(0, 4)}-${slot.slice(4, 6)}-${slot.slice(6, 8)}`,
        date: m.scheduled_at,
        home: abbr.get(m.home_team_id) ?? "?",
        away: abbr.get(m.away_team_id) ?? "?",
        locked:
          m.status !== "SCHEDULED" || Date.parse(m.scheduled_at) <= nowMs
            ? ("started" as const)
            : predicted.has(m.id)
              ? ("predicted" as const)
              : null,
      };
    }),
  };
}

/** Annonces de la compétition en cours, si elle en a ; `sent` : message parti. */
export async function getActiveAnnouncements(competitionId: string): Promise<{ content: Announcements | null; sent: boolean } | null> {
  await assertAdmin();
  const service = getServiceClient();
  const [row, log] = await Promise.all([
    service.from("competition_announcements").select("content").eq("competition_id", competitionId).maybeSingle<{ content: unknown }>(),
    service.from("competition_launch_log").select("user_id", { count: "exact", head: true }).eq("competition_id", competitionId),
  ]);
  if (!row.data) return null;
  return { content: readAnnouncements(row.data.content), sent: (log.count ?? 0) > 0 };
}

export type PastCompetition = { id: string; name: string; type: CompetitionType };

export async function listPastCompetitions(): Promise<PastCompetition[]> {
  await assertAdmin();
  const supabase = await getServerClient();
  const { data } = await supabase
    .from("competitions")
    .select("id, name, type")
    .neq("status", "ACTIVE")
    .order("created_at", { ascending: false })
    .limit(10);
  return (data ?? []) as PastCompetition[];
}

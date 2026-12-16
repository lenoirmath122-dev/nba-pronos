import { isEligiblePlayer } from "@/lib/admin/eligiblePlayers";
import { fetchAll } from "@/lib/admin/fetchAll";
import { isActivated } from "@/lib/admin/playerFilters";
import { isFailure, requireAdmin } from "@/lib/admin/requireAdmin";
import {
  countByDay,
  periodStartIso,
  reminderEffects,
  signupSources,
  type ReminderEffect,
  type ReminderSend,
  type SourceEvent,
  type StatsPeriod,
} from "@/lib/admin/stats";
import { nyDayToSlot, parisDateKey, slotToNyDay } from "@/lib/dates/paris";
import { COUNTED_BET_STATUSES, getMatchParticipation, type MatchParticipation } from "@/lib/queries/admin-participation";
import { getPlayers } from "@/lib/queries/admin-players";
import { getServiceClient } from "@/lib/supabase/service";

// Lecture de /admin/stats (CHANTIER_REFONTE_ADMIN, lot 5). Chiffres sur les
// joueurs éligibles seulement ; l'entonnoir et les sources viennent de
// funnel_events, sans lien avec un compte (les comptes de test y restent).

const XMAS_FIRST_DAY = "2026-12-17";
const XMAS_LAST_DAY = "2026-12-25";
const MAX_MATCHES = 20;
const MAX_SENDS = 15;
const AHEAD_MS = 36 * 60 * 60 * 1000;

const FUNNEL_STEPS = [
  { event: "visit", label: "Visiteurs" },
  { event: "home_view", label: "Accueil vu" },
  { event: "team_picked", label: "Équipe choisie" },
  { event: "prono_added", label: "Prono ajouté" },
  { event: "save_opened", label: "Sauvegarde ouverte" },
  { event: "account_created", label: "Compte créé" },
  { event: "account_validated", label: "Compte validé" },
];

const REMINDER_LABELS: Record<string, string> = {
  MATCH_TONIGHT: "Match ce soir",
  MATCH_8H: "Matchs à venir",
  MATCH_AVAILABLE: "Nouveaux matchs",
  BRACKET_DEADLINE: "Échéance bracket",
};

export type StatsMatch = { matchId: string; scheduledAt: string; label: string; participation: MatchParticipation };

export type AdminStats = {
  eligible: number;
  signups: number;
  activated: number;
  funnel: { label: string; visitors: number }[];
  perDay: { day: string; pronos: number; bets: number }[];
  matches: StatsMatch[];
  bets: { auto: number; manual: number; pending: number };
  ai: { structuration: number; popup: number };
  sends: ReminderEffect[];
  sources: { source: string; count: number }[];
  xmas: { day: string; signups: number; matches: StatsMatch[] }[];
};

type MatchRow = {
  id: string;
  series_id: string;
  scheduled_at: string;
  home_team_id: string | null;
  away_team_id: string | null;
};

const MATCH_COLUMNS = "id, series_id, scheduled_at, home_team_id, away_team_id";

export async function getAdminStats(period: StatsPeriod, nowMs: number): Promise<AdminStats | null> {
  const session = await requireAdmin();
  if (isFailure(session)) return null;
  const { supabase } = session;
  const service = getServiceClient();

  const { data: competition } = await supabase
    .from("competitions")
    .select("id, created_at")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string; created_at: string }>();
  const startIso = periodStartIso(period, nowMs, competition?.created_at ?? null);
  const aheadIso = new Date(nowMs + AHEAD_MS).toISOString();

  const players = await getPlayers();
  const eligible = players.filter((p) => isEligiblePlayer({ status: p.status, role: p.role, is_test: p.isTest }));
  const eligibleIds = new Set(eligible.map((p) => p.userId));

  const [predictions, bets, funnel, ai, reminderRows, broadcasts, matchRows, xmasSeries, teams] = await Promise.all([
    fetchAll<{ user_id: string; match_id: string; validated_at: string | null }>((from, to) =>
      supabase
        .from("match_predictions")
        .select("user_id, match_id, validated_at")
        .neq("status", "DRAFT")
        .gte("validated_at", startIso)
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ user_id: string; status: string; validated_by_admin_id: string | null; created_at: string }>((from, to) =>
      supabase
        .from("bets")
        .select("user_id, status, validated_by_admin_id, created_at")
        .in("status", COUNTED_BET_STATUSES)
        .gte("created_at", startIso)
        .order("id")
        .range(from, to)
    ),
    fetchAll<SourceEvent>((from, to) =>
      supabase
        .from("funnel_events")
        .select("visitor_id, event, utm_source, utm_medium, utm_campaign")
        .gte("created_at", startIso)
        .order("created_at")
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ call_site: string; estimated_cost_usd: number | string }>((from, to) =>
      supabase
        .from("ai_usage_logs")
        .select("call_site, estimated_cost_usd")
        .gte("created_at", startIso)
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ user_id: string; kind: string; sent_at: string }>((from, to) =>
      service.from("reminder_log").select("user_id, kind, sent_at").gte("sent_at", startIso).order("id").range(from, to)
    ),
    service.from("admin_broadcasts").select("id, title").eq("is_test", false).gte("created_at", startIso),
    supabase
      .from("matches")
      .select(MATCH_COLUMNS)
      .gte("scheduled_at", startIso)
      .lte("scheduled_at", aheadIso)
      .order("scheduled_at", { ascending: false })
      .limit(MAX_MATCHES),
    supabase
      .from("series")
      .select("id, slot_index")
      .eq("round", "DAILY")
      .gte("slot_index", nyDayToSlot(XMAS_FIRST_DAY))
      .lte("slot_index", nyDayToSlot(XMAS_LAST_DAY)),
    supabase.from("teams").select("id, abbreviation"),
  ]);

  const broadcastTitles = new Map((broadcasts.data ?? []).map((b) => [b.id as string, b.title as string]));
  const [deliveries, xmasMatches] = await Promise.all([
    broadcastTitles.size === 0
      ? Promise.resolve([])
      : fetchAll<{ broadcast_id: string; user_id: string; sent_at: string | null }>((from, to) =>
          service
            .from("admin_broadcast_deliveries")
            .select("broadcast_id, user_id, sent_at")
            .in("broadcast_id", [...broadcastTitles.keys()])
            .in("status", ["sent", "acked"])
            .order("broadcast_id")
            .order("user_id")
            .order("channel")
            .range(from, to)
        ),
    supabase
      .from("matches")
      .select(MATCH_COLUMNS)
      .in("series_id", (xmasSeries.data ?? []).map((s) => s.id as string))
      .order("scheduled_at"),
  ]);

  const periodMatches = (matchRows.data ?? []) as MatchRow[];
  const cupMatches = (xmasMatches.data ?? []) as MatchRow[];
  const abbrev = new Map((teams.data ?? []).map((t) => [t.id as string, t.abbreviation as string]));
  const participation = await getMatchParticipation(
    supabase,
    [...new Set([...periodMatches, ...cupMatches].map((m) => m.id))],
    eligibleIds
  );
  const toStatsMatch = (m: MatchRow): StatsMatch => ({
    matchId: m.id,
    scheduledAt: m.scheduled_at,
    label: `${abbrev.get(m.away_team_id ?? "") ?? "?"} @ ${abbrev.get(m.home_team_id ?? "") ?? "?"}`,
    participation: participation.get(m.id)!,
  });

  // Effet des envois : les pronos de la fenêtre, avec leur coup d'envoi.
  const tipoffById = new Map<string, string>();
  const pronoMatchIds = [...new Set(predictions.map((p) => p.match_id))];
  for (let i = 0; i < pronoMatchIds.length; i += 200) {
    const { data } = await supabase.from("matches").select("id, scheduled_at").in("id", pronoMatchIds.slice(i, i + 200));
    for (const m of data ?? []) tipoffById.set(m.id as string, m.scheduled_at as string);
  }
  const playerPronos = predictions.filter((p) => eligibleIds.has(p.user_id) && p.validated_at);
  const sends: ReminderSend[] = [
    ...reminderRows.map((r) => {
      const day = parisDateKey(Date.parse(r.sent_at));
      return {
        group: `${r.kind}-${day}`,
        label: REMINDER_LABELS[r.kind] ?? r.kind,
        userId: r.user_id,
        sentAt: r.sent_at,
      };
    }),
    ...deliveries
      .filter((d) => d.sent_at)
      .map((d) => ({
        group: d.broadcast_id,
        label: `Envoi admin : ${broadcastTitles.get(d.broadcast_id) ?? ""}`,
        userId: d.user_id,
        sentAt: d.sent_at!,
      })),
  ].filter((s) => eligibleIds.has(s.userId));

  const playerBets = bets.filter((b) => eligibleIds.has(b.user_id));
  const decided = playerBets.filter((b) => b.status !== "SUBMITTED");

  const spend = (popup: boolean) =>
    ai
      .filter((row) => row.call_site.startsWith("popup") === popup)
      .reduce((total, row) => total + Number(row.estimated_cost_usd), 0);

  const xmasDayBySeries = new Map((xmasSeries.data ?? []).map((s) => [s.id as string, slotToNyDay(s.slot_index as number)]));
  const xmasDays = [...new Set(xmasDayBySeries.values())].sort();

  return {
    eligible: eligible.length,
    signups: eligible.filter((p) => Date.parse(p.createdAt) >= Date.parse(startIso)).length,
    activated: eligible.filter(isActivated).length,
    funnel: FUNNEL_STEPS.map((step) => ({
      label: step.label,
      visitors: new Set(funnel.filter((e) => e.event === step.event).map((e) => e.visitor_id)).size,
    })),
    perDay: countByDay({
      pronos: playerPronos.map((p) => p.validated_at),
      bets: playerBets.map((b) => b.created_at),
    }),
    matches: periodMatches.map(toStatsMatch),
    bets: {
      auto: decided.filter((b) => !b.validated_by_admin_id).length,
      manual: decided.filter((b) => b.validated_by_admin_id).length,
      pending: playerBets.length - decided.length,
    },
    ai: { structuration: spend(false), popup: spend(true) },
    sends: reminderEffects(
      sends,
      playerPronos.flatMap((p) => {
        const tipoffAt = tipoffById.get(p.match_id);
        return tipoffAt ? [{ userId: p.user_id, validatedAt: p.validated_at!, tipoffAt }] : [];
      })
    ).slice(0, MAX_SENDS),
    sources: signupSources(
      funnel,
      new Set(funnel.filter((e) => e.event === "account_created").map((e) => e.visitor_id))
    ),
    xmas: xmasDays.map((day) => ({
      day,
      signups: eligible.filter((p) => parisDateKey(Date.parse(p.createdAt)) === day).length,
      matches: cupMatches.filter((m) => xmasDayBySeries.get(m.series_id) === day).map(toStatsMatch),
    })),
  };
}

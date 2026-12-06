import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToSubscriptions, ttlUntil, type PushSubscriptionRow } from "@/lib/push/send";
import { composeNewMatchesMessage, filterNotYetNotified, type AnnouncedMatch } from "@/lib/push/newMatchesMessage";

// Annonce « nouveau match disponible » aux joueurs ACTIVE en préférence PUSH.
// Appelé par syncSchedule avec les SEULS ids créés dans ce passage (jamais
// « tous les matchs à venir », pour éviter une rafale au premier déploiement).
// Un push par joueur et par passage (regroupé si plusieurs matchs) ; dédoublonné
// via reminder_log (kind MATCH_AVAILABLE, ref_id = match_id).

export async function notifyNewMatches(matchIds: string[]): Promise<{ notified: number }> {
  if (matchIds.length === 0) return { notified: 0 };
  const supabase = getServiceClient();

  const { data: matchesData } = await supabase
    .from("matches")
    .select("id, home_team_id, away_team_id, scheduled_at, series_id")
    .in("id", matchIds)
    .eq("status", "SCHEDULED")
    .not("home_team_id", "is", null)
    .not("away_team_id", "is", null)
    .gt("scheduled_at", new Date().toISOString());
  const rows = (matchesData ?? []) as {
    id: string;
    home_team_id: string;
    away_team_id: string;
    scheduled_at: string;
    series_id: string;
  }[];
  if (rows.length === 0) return { notified: 0 };

  const seriesIds = [...new Set(rows.map((r) => r.series_id))];
  const [{ data: seriesData }, { data: teamsData }, { data: usersData }, { data: loggedData }] = await Promise.all([
    supabase.from("series").select("id, round").in("id", seriesIds),
    supabase.from("teams").select("id, abbreviation"),
    supabase.from("users").select("id").eq("status", "ACTIVE").eq("notification_preference", "PUSH"),
    supabase.from("reminder_log").select("user_id, ref_id").eq("kind", "MATCH_AVAILABLE").in("ref_id", matchIds),
  ]);
  const roundBySeries = new Map((seriesData ?? []).map((s) => [s.id as string, (s.round as string | null) ?? null]));
  const teamById = new Map((teamsData ?? []).map((t) => [t.id as string, t.abbreviation as string]));
  const matches: AnnouncedMatch[] = rows.map((r) => ({
    id: r.id,
    home: teamById.get(r.home_team_id) ?? "?",
    away: teamById.get(r.away_team_id) ?? "?",
    round: roundBySeries.get(r.series_id) ?? null,
    scheduledAt: r.scheduled_at,
  }));

  const pushUsers = (usersData ?? []) as { id: string }[];
  if (pushUsers.length === 0) return { notified: 0 };

  const sentByUser = new Map<string, Set<string>>();
  for (const row of loggedData ?? []) {
    const set = sentByUser.get(row.user_id as string) ?? new Set<string>();
    set.add(row.ref_id as string);
    sentByUser.set(row.user_id as string, set);
  }

  const toNotify = new Map<string, AnnouncedMatch[]>();
  for (const user of pushUsers) {
    const pending = filterNotYetNotified(matches, sentByUser.get(user.id) ?? new Set());
    if (pending.length > 0) toNotify.set(user.id, pending);
  }
  if (toNotify.size === 0) return { notified: 0 };

  const { data: subscriptionsData } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh_key, auth_key")
    .in("user_id", [...toNotify.keys()]);
  const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const row of subscriptionsData ?? []) {
    const list = subscriptionsByUser.get(row.user_id) ?? [];
    list.push(row);
    subscriptionsByUser.set(row.user_id, list);
  }

  const deadSubscriptionIds = new Set<string>();
  let notified = 0;

  for (const [userId, pending] of toNotify) {
    const subscriptions = subscriptionsByUser.get(userId) ?? [];
    if (subscriptions.length === 0) continue;

    const earliest = pending.reduce((a, b) => (a.scheduledAt <= b.scheduledAt ? a : b));
    const { deadSubscriptionIds: dead } = await sendPushToSubscriptions(
      subscriptions,
      composeNewMatchesMessage(pending),
      { ttlSeconds: ttlUntil(earliest.scheduledAt) }
    );
    dead.forEach((id) => deadSubscriptionIds.add(id));

    await supabase
      .from("reminder_log")
      .insert(pending.map((m) => ({ user_id: userId, kind: "MATCH_AVAILABLE", ref_id: m.id })));
    notified += 1;
  }

  if (deadSubscriptionIds.size > 0) {
    await supabase.from("push_subscriptions").delete().in("id", [...deadSubscriptionIds]);
  }

  return { notified };
}

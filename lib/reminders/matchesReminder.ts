import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToSubscriptions, ttlUntil, type PushSubscriptionRow } from "@/lib/push/send";
import { unpublishedDailySeriesIds } from "@/lib/queries/dailyVisibility";
import { composeMatchesReminderMessage, type ReminderKind } from "@/lib/push/matchList";

// Rappel "match du soir non pronostiqué" (backlog "Rappels ciblés", PRIORITÉ).
// Fenêtre de déclenchement (choix d'implémentation, non fixé par le backlog —
// qui liste le QUOI, pas le QUAND, BACKLOG_V1.md en-tête) : matchs dont le
// coup d'envoi tombe dans les 4 prochaines heures, plutôt qu'une notion de
// "jour du match" (éviterait un calcul de fuseau/journée en plus, alors que
// "quelques heures avant" couvre déjà le besoin exprimé : relancer avant que
// ce soit trop tard pour pronostiquer). À ajuster si l'usage montre qu'il
// faut un délai différent.
const WINDOW_HOURS = 4;
// Premier rappel, plus tôt : matchs dont le coup d'envoi tombe entre 4 h et 8 h.
// Les deux fenêtres ne se chevauchent pas ; un match entré tard dans la fenêtre
// (moins de 4 h) ne reçoit que le rappel « ce soir ».
const EARLY_WINDOW_HOURS = 8;

type MatchRow = {
  id: string;
  home_team_id: string;
  away_team_id: string;
  scheduled_at: string;
  series_id: string;
};

type TeamRow = { id: string; abbreviation: string };

export async function runMatchesReminder(): Promise<{ notified: number; matchesChecked: number }> {
  const supabase = getServiceClient();

  // Seuls comptent les matchs encore à pronostiquer (SCHEDULED, équipes connues)
  // d'une compétition ACTIVE : un match reporté/annulé non resynchronisé, ou
  // d'une compétition archivée (tests), ne doit jamais déclencher de push.
  const { data: activeCompetitions } = await supabase.from("competitions").select("id").eq("status", "ACTIVE");
  const competitionIds = (activeCompetitions ?? []).map((c) => c.id as string);
  if (competitionIds.length === 0) return { notified: 0, matchesChecked: 0 };

  const nowMs = Date.now();
  const tonightLimitMs = nowMs + WINDOW_HOURS * 60 * 60 * 1000;
  const windowEnd = new Date(nowMs + EARLY_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
  const { data: matchesData } = await supabase
    .from("matches")
    .select("id, home_team_id, away_team_id, scheduled_at, series_id")
    .in("competition_id", competitionIds)
    .eq("status", "SCHEDULED")
    .not("home_team_id", "is", null)
    .not("away_team_id", "is", null)
    .gt("scheduled_at", new Date(nowMs).toISOString())
    .lte("scheduled_at", windowEnd);

  const candidates = (matchesData ?? []) as MatchRow[];
  if (candidates.length === 0) return { notified: 0, matchesChecked: 0 };

  // Matchs « Match du jour » dont le jour n'est pas encore publié : ce job lit
  // en service_role, donc sans le filtre des écrans joueur.
  const seriesIds = [...new Set(candidates.map((m) => m.series_id))];
  const { data: seriesData } = await supabase.from("series").select("id, round, slot_index").in("id", seriesIds);
  const hiddenSeries = new Set(
    unpublishedDailySeriesIds(
      ((seriesData ?? []) as { id: string; round: string; slot_index: number }[])
        .filter((s) => s.round === "DAILY")
        .map((s) => ({ id: s.id, slot_index: s.slot_index })),
      nowMs
    )
  );
  const matches = candidates.filter((m) => !hiddenSeries.has(m.series_id));
  if (matches.length === 0) return { notified: 0, matchesChecked: 0 };

  const matchIds = matches.map((m) => m.id);

  const [{ data: predictionsData }, { data: activeUsersData }, { data: teamsData }] = await Promise.all([
    supabase.from("match_predictions").select("match_id, user_id").in("match_id", matchIds).neq("status", "DRAFT"),
    supabase
      .from("users")
      .select("id, notification_preference")
      .eq("status", "ACTIVE")
      .eq("notification_preference", "PUSH"),
    supabase.from("teams").select("id, abbreviation"),
  ]);

  const committedByMatch = new Map<string, Set<string>>();
  for (const row of predictionsData ?? []) {
    const set = committedByMatch.get(row.match_id) ?? new Set<string>();
    set.add(row.user_id);
    committedByMatch.set(row.match_id, set);
  }

  const pushUsers = (activeUsersData ?? []) as { id: string }[];
  if (pushUsers.length === 0) return { notified: 0, matchesChecked: matches.length };

  const teamById = new Map(((teamsData ?? []) as TeamRow[]).map((t) => [t.id, t.abbreviation]));

  // Dédoublonnage : une ligne (user_id, kind, match_id) déjà présente = déjà
  // notifié pour CE match et CE rappel, ne jamais renvoyer.
  const { data: alreadySentData } = await supabase
    .from("reminder_log")
    .select("user_id, ref_id, kind")
    .in("kind", ["MATCH_TONIGHT", "MATCH_8H"])
    .in("ref_id", matchIds);
  const alreadySent = new Set((alreadySentData ?? []).map((r) => `${r.kind}:${r.user_id}:${r.ref_id}`));

  // Un seul push par joueur et par fenêtre, listant tous ses matchs non
  // pronostiqués (au lieu d'un push par match : jusqu'à 10 notifs un soir chargé).
  const toNotify = new Map<string, { userId: string; kind: ReminderKind; matches: MatchRow[] }>();
  for (const match of matches) {
    const kind: ReminderKind = new Date(match.scheduled_at).getTime() <= tonightLimitMs ? "MATCH_TONIGHT" : "MATCH_8H";
    const committed = committedByMatch.get(match.id) ?? new Set<string>();
    for (const user of pushUsers) {
      if (committed.has(user.id)) continue;
      if (alreadySent.has(`${kind}:${user.id}:${match.id}`)) continue;
      const key = `${kind}:${user.id}`;
      const entry = toNotify.get(key) ?? { userId: user.id, kind, matches: [] };
      entry.matches.push(match);
      toNotify.set(key, entry);
    }
  }
  if (toNotify.size === 0) return { notified: 0, matchesChecked: matches.length };

  const userIds = [...new Set([...toNotify.values()].map((t) => t.userId))];
  const { data: subscriptionsData } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh_key, auth_key")
    .in("user_id", userIds);
  const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const row of subscriptionsData ?? []) {
    const list = subscriptionsByUser.get(row.user_id) ?? [];
    list.push(row);
    subscriptionsByUser.set(row.user_id, list);
  }

  const deadSubscriptionIds = new Set<string>();
  let notified = 0;

  for (const { userId, kind, matches: pending } of toNotify.values()) {
    const subscriptions = subscriptionsByUser.get(userId) ?? [];
    if (subscriptions.length === 0) continue; // préférence PUSH mais aucun abonnement navigateur actif

    const listed = pending.map((m) => ({
      home: teamById.get(m.home_team_id) ?? "?",
      away: teamById.get(m.away_team_id) ?? "?",
      scheduledAt: m.scheduled_at,
    }));
    const earliest = pending.reduce((x, y) => (x.scheduled_at <= y.scheduled_at ? x : y));
    const { deadSubscriptionIds: dead } = await sendPushToSubscriptions(
      subscriptions,
      composeMatchesReminderMessage(kind, listed),
      { ttlSeconds: ttlUntil(earliest.scheduled_at) }
    );
    dead.forEach((id) => deadSubscriptionIds.add(id));

    await supabase
      .from("reminder_log")
      .insert(pending.map((m) => ({ user_id: userId, kind, ref_id: m.id })));
    notified += 1;
  }

  if (deadSubscriptionIds.size > 0) {
    await supabase.from("push_subscriptions").delete().in("id", [...deadSubscriptionIds]);
  }

  return { notified, matchesChecked: matches.length };
}

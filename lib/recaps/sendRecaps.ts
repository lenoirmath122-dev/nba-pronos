import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToSubscriptions, type PushSubscriptionRow } from "@/lib/push/send";
import { DAILY_PUBLISH_HOUR_PARIS, parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";
import { getAllTeams } from "@/lib/queries/teams";
import { canReceiveRecap } from "./access";
import { personalRecap } from "./build";
import { loadCompetitionRecap, loadUpcomingMatches } from "./load";
import { dailyPeriod, recapBoundaryIso, recapKindFor, recapSendIso, weeklyPeriod } from "./period";
import { dailyPushText, weeklyPushText, type DailyMatchAnnounce, type PushText } from "./text";
import { getTrashTalkArticles } from "./trashtalkFeed";
import { loadJournalNotice, type JournalNotice } from "@/lib/nightJournal/notice";
import { journalPath, journalPushText } from "@/lib/nightJournal/notifyText";

// Envoi des récaps du matin (p3-10), appelé par /api/recaps (cron Vercel
// à 7h, 8h, 9h, 10h et 11h UTC ; GitHub Actions en secours). Ne fait rien avant
// 10h Paris (RECAP_SEND_HOUR, depuis le 18/12/2026 ; la fenêtre du récap est
// bornée à 9h) : en hiver le passage de 9h UTC envoie, en été celui de 8h UTC ;
// les suivants ne retrouvent que des joueurs déjà servis (recap_log). Au-delà de 3h de retard (cron GitHub très en retard), on
// renonce plutôt que d'envoyer un « récap du matin » l'après-midi.
const MAX_DELAY_MS = 3 * 60 * 60 * 1000;

export type RecapRunResult = {
  skipped?: string;
  kind?: string;
  notified: number;
  candidates: number;
  onlyUser?: boolean;
  /** Push qui renvoient vers le Journal de la nuit (édition publiée). */
  journalLinked?: number;
};

// `onlyUserId` restreint l'envoi à un seul compte (test manuel) : il ne fait
// que RÉDUIRE l'audience, tous les autres filtres et la déduplication restent.
export async function runRecaps(
  nowMs: number = Date.now(),
  options: { force?: boolean; onlyUserId?: string } = {}
): Promise<RecapRunResult> {
  const recapDate = parisDateKey(nowMs);
  const boundaryMs = Date.parse(recapBoundaryIso(recapDate));
  const sendMs = Date.parse(recapSendIso(recapDate));
  if (!options.force) {
    if (nowMs < sendMs) return { skipped: "avant 10h (Paris)", notified: 0, candidates: 0 };
    if (nowMs > sendMs + MAX_DELAY_MS) return { skipped: "trop tard dans la journée", notified: 0, candidates: 0 };
  }

  const supabase = getServiceClient();
  const { data: competition, error: competitionError } = await supabase
    .from("competitions")
    .select("id, type")
    .eq("status", "ACTIVE")
    .maybeSingle<{ id: string; type: string }>();
  // Une erreur de lecture ne doit pas se confondre avec « aucune compétition »
  // (tous les récaps s'arrêteraient sans bruit).
  if (competitionError) throw new Error(`Lecture de la compétition : ${competitionError.message}`);
  if (!competition) return { skipped: "aucune compétition active", notified: 0, candidates: 0 };
  const isDaily = competition.type === "DAILY_MATCH";
  // Un lancement forcé avant la publication du match du jour (10h Paris,
  // indépendante de RECAP_HOUR) écrirait recap_log sans l'annoncer et priverait
  // le vrai passage.
  const publishMs = Date.parse(parisLocalToUtcIso(`${recapDate}T${String(DAILY_PUBLISH_HOUR_PARIS).padStart(2, "0")}:00`));
  if (isDaily && nowMs < publishMs) {
    return { skipped: "match du jour pas encore publié (avant 10h Paris)", notified: 0, candidates: 0 };
  }

  // Classement hebdo actif : le hebdo part à la main (bouton admin, `lib/weekly/sendWeeklyRecap.ts`),
  // le lundi reçoit le journalier. Lecture SÉPARÉE et tolérante : si la
  // migration du classement hebdo n'est pas poussée, la colonne manque et on
  // garde le comportement historique plutôt que d'arrêter tous les récaps.
  const { data: weeklyFlag, error: weeklyFlagError } = await supabase
    .from("competitions")
    .select("weekly_ranking")
    .eq("id", competition.id)
    .maybeSingle<{ weekly_ranking: boolean }>();
  // Colonne absente = migration pas poussée, toléré ; toute autre erreur
  // (réseau...) lèverait sinon un hebdo un lundi où le classement hebdo est actif.
  if (weeklyFlagError && !/weekly_ranking|does not exist|column/i.test(weeklyFlagError.message)) {
    throw new Error(`Lecture de weekly_ranking : ${weeklyFlagError.message}`);
  }
  const kind = recapKindFor(recapDate, { weeklyAutoSend: !weeklyFlag?.weekly_ranking });

  let usersQuery = supabase
    .from("users")
    .select("id")
    .eq("status", "ACTIVE")
    .eq("notification_preference", "PUSH")
    .eq("recap_enabled", true);
  if (options.onlyUserId) usersQuery = usersQuery.eq("id", options.onlyUserId);
  const { data: usersData } = await usersQuery;
  const { data: alreadySent } = await supabase
    .from("recap_log")
    .select("user_id")
    .eq("kind", kind)
    .eq("recap_date", recapDate);
  const sent = new Set((alreadySent ?? []).map((row) => row.user_id as string));
  const candidates = ((usersData ?? []) as { id: string }[])
    .map((row) => row.id)
    .filter((userId) => !sent.has(userId) && canReceiveRecap(userId, kind));
  const onlyUser = options.onlyUserId ? { onlyUser: true } : {};
  if (candidates.length === 0) return { kind, notified: 0, candidates: 0, ...onlyUser };

  const period = kind === "WEEKLY" ? weeklyPeriod(recapDate) : { ...dailyPeriod(nowMs), endIso: new Date(boundaryMs).toISOString(), inProgress: false };
  const [recap, upcoming, teams, { data: subscriptionsData }] = await Promise.all([
    loadCompetitionRecap(supabase, competition.id, period, getTrashTalkArticles),
    loadUpcomingMatches(supabase, competition.id, nowMs),
    isDaily ? getAllTeams() : Promise.resolve([]),
    supabase.from("push_subscriptions").select("id, user_id, endpoint, p256dh_key, auth_key").in("user_id", candidates),
  ]);

  const abbreviationById = new Map(teams.map((team) => [team.id, team.abbreviation]));
  type UpcomingMatch = { homeTeamId: string; awayTeamId: string; scheduledAt: string; isDaily: boolean };
  const announceFor = (remaining: UpcomingMatch[]): DailyMatchAnnounce | null => {
    const match = remaining[0];
    const home = match ? abbreviationById.get(match.homeTeamId) : undefined;
    const away = match ? abbreviationById.get(match.awayTeamId) : undefined;
    // Équipes inconnues : mieux vaut le push générique qu'un « ? - ? ».
    if (!match?.isDaily || !home || !away) return null;
    // Plusieurs matchs du jour (25/12) : on les liste tous (ordre du coup
    // d'envoi). Un match aux équipes inconnues est simplement omis.
    const labels = remaining
      .filter((m) => m.isDaily)
      .map((m) => {
        const h = abbreviationById.get(m.homeTeamId);
        const a = abbreviationById.get(m.awayTeamId);
        return h && a ? `${h} - ${a}` : null;
      })
      .filter((label): label is string => label !== null);
    return { label: `${home} - ${away}`, kickoffIso: match.scheduledAt, ...(labels.length > 1 ? { labels } : {}) };
  };

  const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const row of subscriptionsData ?? []) {
    const list = subscriptionsByUser.get(row.user_id) ?? [];
    list.push(row);
    subscriptionsByUser.set(row.user_id, list);
  }

  // Journal de la nuit (Lot 4) : si l'édition du jour est PUBLISHED, le push renvoie
  // vers elle ; sinon (éteint, brouillon, bloquée, en retard) le récap est inchangé.
  // Le récap hebdomadaire garde son texte. Une lecture en échec ne bloque jamais l'envoi.
  const journal: JournalNotice =
    kind === "DAILY" ? await loadJournalNotice(recapDate, nowMs, candidates) : { kind: "off" };

  const deadSubscriptionIds = new Set<string>();
  let notified = 0;
  let journalLinked = 0;

  for (const userId of candidates) {
    const subscriptions = subscriptionsByUser.get(userId) ?? [];
    if (subscriptions.length === 0) continue;

    const me = personalRecap(recap, userId);
    const predicted = upcoming.predictedByUser.get(userId) ?? new Set<string>();
    const remaining = upcoming.matches.filter((match) => !predicted.has(match.id));
    const dailyMatch = announceFor(remaining);
    let text: PushText | null;
    if (kind === "WEEKLY") {
      text = weeklyPushText(recap, me, userId, dailyMatch);
    } else {
      text = dailyPushText(me, {
        matchesToPredict: remaining.length,
        firstKickoffIso: remaining[0]?.scheduledAt ?? null,
        dailyMatch,
      });
    }
    let url = dailyMatch ? "/play" : "/home#recap";
    if (kind === "DAILY" && journal.kind === "ready") {
      text = journalPushText(text, journal.headlineFor(userId));
      url = journalPath("push");
      journalLinked += 1;
    }
    if (!text) continue;

    const { deadSubscriptionIds: dead } = await sendPushToSubscriptions(
      subscriptions,
      { ...text, url },
      // Un récap du matin n'a plus d'intérêt le soir.
      { ttlSeconds: 12 * 60 * 60 }
    );
    dead.forEach((id) => deadSubscriptionIds.add(id));

    await supabase.from("recap_log").insert({ user_id: userId, kind, recap_date: recapDate });
    notified += 1;
  }

  if (deadSubscriptionIds.size > 0) {
    await supabase.from("push_subscriptions").delete().in("id", [...deadSubscriptionIds]);
  }

  return { kind, notified, candidates: candidates.length, ...(journalLinked > 0 ? { journalLinked } : {}), ...onlyUser };
}

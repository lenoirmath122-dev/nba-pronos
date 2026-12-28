import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAnnouncements } from "@/lib/announcements/content";
import { parisDateKey, parisLocalToUtcIso } from "@/lib/dates/paris";
import { hasActivePush } from "@/lib/email/channel";
import { sendEmail, siteUrl, unsubscribeUrl } from "@/lib/email/send";
import { launchEmail } from "@/lib/email/templates";
import { sendPushToSubscriptions, ttlUntil, type PushSubscriptionRow } from "@/lib/push/send";
import { getServiceClient } from "@/lib/supabase/service";

// Message de lancement d'une compétition : envoi UNIQUE, le jour réglé dans
// l'admin (competition_announcements.content.launch), entre 9h et 12h (Paris), à
// tous les joueurs ACTIVE. Push si le push est actif, sinon e-mail (si les
// rappels par e-mail sont activés : un refus est respecté). Un joueur dont tous
// les abonnements push sont morts bascule sur l'e-mail.
//
// La ligne est RÉSERVÉE avant l'envoi dans competition_launch_log (clé :
// compétition + joueur) : deux passages ne servent jamais deux fois le même
// joueur. Un envoi qui échoue libère sa réservation ; un passage interrompu en
// plein envoi ne renvoie pas (au plus une fois). Sans annonce réglée, rien.

const FIRST_HOUR = "09:00";
const LAST_HOUR = "12:00"; // exclu : plus un message « du matin »

export type LaunchResult = {
  skipped?: string;
  dryRun?: boolean;
  push: number;
  email: number;
  /** Ni push, ni e-mail de rappel activé. */
  unreachable: number;
  alreadySent: number;
  failed: number;
};

type Options = { dryRun?: boolean };
type Deps = {
  client?: SupabaseClient;
  push?: typeof sendPushToSubscriptions;
  email?: typeof sendEmail;
  address?: (userId: string) => Promise<string | null>;
};
type UserRow = { id: string; pseudo: string; email_reminders_enabled: boolean };

/** false : déjà servi par un autre passage. Toute autre erreur remonte. */
function reservation(error: { message: string; code?: string } | null): boolean {
  if (error?.code === "23505") return false;
  check(error, "Réservation de l'envoi");
  return true;
}

function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what} : ${error.message}`);
}

export async function runLaunchReminder(nowMs: number = Date.now(), options: Options = {}, deps: Deps = {}): Promise<LaunchResult> {
  const dryRun = options.dryRun === true;
  const result: LaunchResult = { push: 0, email: 0, unreachable: 0, alreadySent: 0, failed: 0, ...(dryRun ? { dryRun } : {}) };
  const client = deps.client ?? getServiceClient();
  const pushSender = deps.push ?? sendPushToSubscriptions;
  const emailSender = deps.email ?? sendEmail;
  const address =
    deps.address ??
    (async (userId: string) => {
      const { data } = await client.auth.admin.getUserById(userId);
      return data.user?.email ?? null;
    });

  const { data: competition, error: competitionError } = await client
    .from("competitions")
    .select("id")
    .eq("status", "ACTIVE")
    .maybeSingle();
  check(competitionError, "Lecture de la compétition");
  if (!competition) return { ...result, skipped: "aucune compétition active" };
  const competitionId = (competition as { id: string }).id;

  const { data: row, error: rowError } = await client
    .from("competition_announcements")
    .select("content")
    .eq("competition_id", competitionId)
    .maybeSingle();
  check(rowError, "Lecture des annonces");
  const launch = readAnnouncements((row as { content?: unknown } | null)?.content)?.launch;
  if (!launch?.enabled || !launch.title.trim() || !launch.body.trim()) {
    return { ...result, skipped: "aucun message de lancement réglé" };
  }
  // Le dry-run ne fait que compter : il ignore le jour et l'horaire.
  const today = parisDateKey(nowMs);
  if (!dryRun) {
    const from = Date.parse(parisLocalToUtcIso(`${today}T${FIRST_HOUR}`));
    const to = Date.parse(parisLocalToUtcIso(`${today}T${LAST_HOUR}`));
    if (launch.date !== today || nowMs < from || nowMs >= to) {
      return { ...result, skipped: `hors du créneau (${launch.date}, 9h-12h Paris)` };
    }
  }

  const [{ data: usersData, error: usersError }, log] = await Promise.all([
    client.from("users").select("id, pseudo, email_reminders_enabled").eq("status", "ACTIVE"),
    client.from("competition_launch_log").select("user_id").eq("competition_id", competitionId),
  ]);
  check(usersError, "Lecture des joueurs");
  check(log.error, "Lecture du journal d'envoi");
  const served = new Set((log.data ?? []).map((r) => r.user_id as string));
  const users = ((usersData ?? []) as UserRow[]).filter((user) => !served.has(user.id));
  result.alreadySent = served.size;
  if (users.length === 0) return result;

  const ids = users.map((user) => user.id);
  const [activePush, { data: subscriptionsData, error: subscriptionsError }] = await Promise.all([
    hasActivePush(client, ids),
    client.from("push_subscriptions").select("id, user_id, endpoint, p256dh_key, auth_key").in("user_id", ids),
  ]);
  check(subscriptionsError, "Lecture des abonnements push");
  const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const row of (subscriptionsData ?? []) as (PushSubscriptionRow & { user_id: string })[]) {
    subscriptionsByUser.set(row.user_id, [...(subscriptionsByUser.get(row.user_id) ?? []), row]);
  }

  const push = { title: launch.title, body: launch.body, url: "/play" };
  const ttlSeconds = ttlUntil(parisLocalToUtcIso(`${today}T23:59`));

  for (const user of users) {
    const reserve = (channel: "PUSH" | "EMAIL") =>
      client.from("competition_launch_log").insert({ competition_id: competitionId, user_id: user.id, channel });
    const release = () =>
      client.from("competition_launch_log").delete().eq("competition_id", competitionId).eq("user_id", user.id);
    let reserved = false;
    // Un joueur en échec ne bloque pas les suivants.
    try {
      const subscriptions = activePush.has(user.id) ? (subscriptionsByUser.get(user.id) ?? []) : [];
      if (subscriptions.length > 0) {
        if (dryRun) {
          result.push += 1;
          continue;
        }
        if (!reservation((await reserve("PUSH")).error)) continue;
        reserved = true;
        const { deadSubscriptionIds, failedCount = 0 } = await pushSender(subscriptions, push, { ttlSeconds });
        if (deadSubscriptionIds.length > 0) await client.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
        // Parti sur aucun appareil à cause d'une panne : à retenter.
        if (failedCount > 0 && failedCount + deadSubscriptionIds.length >= subscriptions.length) {
          throw new Error("push non délivré");
        }
        if (deadSubscriptionIds.length < subscriptions.length) {
          result.push += 1;
          continue;
        }
      }

      const to = user.email_reminders_enabled && !dryRun ? await address(user.id) : null;
      if (!user.email_reminders_enabled || (!dryRun && !to)) {
        if (reserved) await release();
        result.unreachable += 1;
        continue;
      }
      if (dryRun) {
        result.email += 1;
        continue;
      }
      if (!reserved) {
        if (!reservation((await reserve("EMAIL")).error)) continue;
        reserved = true;
      }
      const content = launchEmail({
        pseudo: user.pseudo,
        title: launch.title,
        body: launch.body,
        playUrl: `${siteUrl()}/play?utm_source=email&utm_medium=transactional&utm_campaign=competition_launch`,
        manageUrl: `${siteUrl()}/profile/notifications`,
        unsubscribeUrl: unsubscribeUrl(user.id, "reminders"),
      });
      await emailSender(
        { to: to as string, ...content },
        { userId: user.id, scope: "reminders" },
        { idempotencyKey: `launch/${competitionId}/${user.id}` },
      );
      result.email += 1;
    } catch (error) {
      if (reserved) await release();
      console.error("runLaunchReminder : envoi en échec —", error instanceof Error ? error.message : error);
      result.failed += 1;
    }
  }
  return result;
}
